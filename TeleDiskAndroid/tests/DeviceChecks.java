package net.antoniofradique.teledisk;

import android.app.*;
import android.content.*;
import android.database.*;
import android.graphics.*;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.util.Base64;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import java.io.*;

// Instrumentation is compiled into a separate test APK, never into the release.
public final class DeviceChecks extends Instrumentation {
    private Context context;
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private String phase;
    @Override public void onCreate(Bundle args){
        super.onCreate(args);
        phase=args.getString("bootTest","");
        start();
    }
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            context=getTargetContext();
            if(phase.equals("restore")){
                check(context.getSystemService(UserManager.class).isUserUnlocked());
                checkFolder();
                result.putString("result","BOOT_KEYS_OK");
                finish(Activity.RESULT_OK,result);
                return;
            }
            check(ApkUpdate.trustedRedirect(new java.net.URL("https://release-assets.githubusercontent.com/github-production-release-asset/1/file")));
            check(!ApkUpdate.trustedRedirect(new java.net.URL("https://release-assets.githubusercontent.com.example.org/github-production-release-asset/1/file")));
            check(!ApkUpdate.trustedRedirect(new java.net.URL("http://release-assets.githubusercontent.com/github-production-release-asset/1/file")));
            boolean rejected=false;
            try{
                ApkUpdate.validate(context,new File(context.getApplicationInfo().sourceDir),
                    context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionName);
            }catch(IOException expected){rejected=true;}
            check(rejected);
            // The test emulator can expose its connection as cellular or Wi-Fi.
            context.getSharedPreferences("settings",0).edit().putString("transfer","{\"wifi\":false}").commit();
            checkDrive();
            checkWrites();

            Intent open=new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity a=startActivitySync(open);
            checkPreview(a,"image");
            checkPreview(a,"pdf");
            checkScreenOff();
            checkFolder();
            if(phase.equals("prepare"))prepareBoot();
            runOnMainSync(a::finish);
            result.putString("result","NATIVE_CHECKS_OK");
            finish(Activity.RESULT_OK,result);
        }catch(Throwable failure){
            result.putString("error",android.util.Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED,result);
        }
    }

    private String js(String script)throws Exception{
        CompletableFuture<String> result=new CompletableFuture<>();
        runOnMainSync(()->{
            try{
                java.lang.reflect.Field field=TransferEngine.class.getDeclaredField("web");
                field.setAccessible(true);
                android.webkit.WebView web=(android.webkit.WebView)field.get(TransferEngine.current);
                web.evaluateJavascript(script,result::complete);
            }catch(Exception e){result.completeExceptionally(e);}
        });
        return result.get(15,TimeUnit.SECONDS);
    }
    private void until(String expression)throws Exception{
        for(int i=0;i<100;i++){
            if("true".equals(js("Boolean("+expression+")")))return;
            Thread.sleep(150);
        }
        throw new AssertionError(expression+" "+js("document.body.innerText.slice(-250)"));
    }
    private void shell(String command)throws Exception{
        try(InputStream in=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand(command))){
            while(in.read()!=-1){}
        }
    }
    private void checkScreenOff()throws Exception{
        until("document.querySelector('#login') && document.body.innerText.includes('emulator')");
        js("(()=>{const f=document.querySelector('#login');f.apiId.value='12345';f.apiHash.value='0'.repeat(32);"+
            "f.phone.value='+351900000000';window.codeDelay=27;f.requestSubmit()})()");
        until("document.querySelector('#codeSeconds').textContent==='27 s' && document.querySelector('#login button').disabled");
        until("document.querySelector('#codeSeconds').textContent==='26 s'");
        js("document.querySelector('#login').requestSubmit()");
        Thread.sleep(14000);
        until("document.querySelector('#codeWait').hidden && !document.querySelector('#login button').disabled");
        check("1".equals(js("window.phoneRequests")));
        js("document.querySelector('#login button').click()");
        until("document.querySelector('#add')");
        js("(()=>{window.holdNext=true;const u=document.querySelector('#upload'),d=new DataTransfer();"+
            "d.items.add(new File([new Uint8Array(1050000)],'asleep.bin'));u.files=d.files;u.onchange({target:u})})()");
        until("document.querySelector('#dialog .primary')");
        js("document.querySelector('#dialog .primary').click()");
        until("window.releaseTest");
        for(int n=0;n<40&&TransferService.running==null;n++)Thread.sleep(150);
        check(TransferService.running!=null);
        runOnMainSync(()->TransferEngine.current.control("pause"));
        until("document.querySelector('#pause').textContent==='Resume'");
        try{
            shell("input keyevent KEYCODE_SLEEP");
            Thread.sleep(1500);
            PowerManager power=context.getSystemService(PowerManager.class);
            check(!power.isInteractive());
            js("window.releaseTest()");
            Thread.sleep(500);
            check("true".equals(js("!document.querySelector('#progress').hidden")));
            runOnMainSync(()->TransferEngine.current.control("resume"));
            until("document.querySelector('.row')?.textContent.includes('asleep.bin') && document.querySelector('#progress').hidden");
            check(!power.isInteractive());
            for(int n=0;n<40&&TransferService.running!=null;n++)Thread.sleep(150);
            check(TransferService.running==null);
            // With no watch selected the scheduled command must stay idle.
            CompletableFuture<String> receipt=new CompletableFuture<>();
            runOnMainSync(()->TransferEngine.current.scheduled(receipt));
            String state=receipt.get(20,TimeUnit.SECONDS);
            check(state.equals("idle")||state.equals("skip"));
        }finally{shell("input keyevent KEYCODE_WAKEUP");shell("wm dismiss-keyguard");}
    }

    private void checkDrive() throws Exception {
        byte[] source=new byte[1048583];
        new Random(9).nextBytes(source);
        java.util.concurrent.atomic.AtomicInteger reads=new java.util.concurrent.atomic.AtomicInteger();
        TeleDiskProvider.Reader reader=(id,rev,offset,n)->{
            reads.incrementAndGet();
            return Arrays.copyOfRange(source,(int)offset,(int)offset+n);
        };
        String auth=TeleDiskProvider.AUTHORITY;
        JSONArray docs=new JSONArray()
            .put(new JSONObject().put("name","TeleDisk").put("id","root").put("parent","").put("dir",true))
            .put(new JSONObject().put("name","test.txt").put("id","sample").put("parent","root")
                 .put("dir",false).put("size",source.length));
        ContentResolver r=context.getContentResolver();
        Uri file=DocumentsContract.buildDocumentUri(auth,"sample");
        TeleDiskProvider.publish(context,docs.toString(),reader);
        try{
            try(Cursor c=r.query(DocumentsContract.buildRootsUri(auth),null,null,null,null)){
                check(c.moveToFirst());
            }
            try(Cursor c=r.query(DocumentsContract.buildChildDocumentsUri(auth,"root"),null,null,null,null)){
                check(c.moveToFirst() && c.getCount()==1);
            }
            check(reads.get()==0); // Browsing metadata must never fetch file contents.
            try(ParcelFileDescriptor fd=r.openFileDescriptor(file,"r");
                FileInputStream in=new ParcelFileDescriptor.AutoCloseInputStream(fd)){
                check(fd.getStatSize()==source.length);
                in.getChannel().position(source.length-4);
                check(in.read()==(source[source.length-4]&255));
                in.getChannel().position(3);
                check(in.read()==(source[3]&255));
            }
            try(ParcelFileDescriptor fd=r.openFileDescriptor(file,"w")){check(fd==null);}
            catch(FileNotFoundException expected){}
        }finally{TeleDiskProvider.clear(context,reader);}
        try(ParcelFileDescriptor fd=r.openFileDescriptor(file,"r")){check(fd==null);}
        catch(FileNotFoundException expected){}
    }

    private void checkWrites() throws Exception {
        String auth=TeleDiskProvider.AUTHORITY;
        Uri root=DocumentsContract.buildDocumentUri(auth,"drive");
        ContentResolver r=context.getContentResolver();
        String owner="42_7";
        JSONArray docs=new JSONArray().put(new JSONObject().put("name","Test").put("id","drive").put("parent","").put("dir",true));
        Map<String,byte[]> content=new ConcurrentHashMap<>();
        TeleDiskProvider.Reader reader=(id,rev,offset,n)->Arrays.copyOfRange(content.get(id),(int)offset,(int)offset+n);
        Semaphore done=new Semaphore(0);
        TeleDiskProvider.Writer writer=new TeleDiskProvider.Writer(){
            public String send(JSONObject req) throws Exception {
                String action=req.getString("action");
                if(Arrays.asList("copy","move","rename","trash").contains(action)){
                    String id=req.getString("id");
                    for(int i=1;i<docs.length();i++){
                        JSONObject source=docs.getJSONObject(i);
                        if(!id.equals(source.getString("id")))continue;
                        if(action.equals("trash")){docs.remove(i);content.remove(id);}
                        else{
                            JSONObject entry=new JSONObject(source.toString());
                            entry.put("parent",req.getString("parent")).put("name",req.getString("name"));
                            if(action.equals("copy")){
                                content.put("copy",content.get(id));id="copy";docs.put(entry.put("id",id));
                            }else docs.put(i,entry);
                        }
                        TeleDiskProvider.publish(context,docs.toString(),reader,this,owner);
                        return id;
                    }
                    throw new IOException();
                }
                boolean dir=action.equals("mkdir");
                String id=dir?"sub":req.getString("id");
                if(!dir){
                    if(req.getString("name").equals("offline"))throw new IOException();
                    req.put("owner",owner).put("offset",0).put("count",req.getLong("size"));
                    content.put(id,Base64.decode(WriteDraft.handle(context,"draftRead",req.toString(),null),Base64.DEFAULT));
                }
                JSONObject entry=new JSONObject(req.toString()).put("id",id).put("dir",dir);
                if(dir||req.getBoolean("fresh"))docs.put(entry);
                else docs.put(2,entry);
                TeleDiskProvider.publish(context,docs.toString(),reader,this,owner);
                return id;
            }
            public void finished(){done.release();}
        };
        String args=new JSONObject().put("owner",owner).toString();
        TeleDiskProvider.publish(context,docs.toString(),reader,writer,owner);
        try{
            Uri sub=DocumentsContract.createDocument(r,root,DocumentsContract.Document.MIME_TYPE_DIR,"Folder");
            check(sub!=null);
            Uri item=DocumentsContract.createDocument(r,sub,"text/plain","file.txt");
            check(item!=null&&DocumentsContract.isChildDocument(r,root,item));
            try(OutputStream out=r.openOutputStream(item,"w")){out.write(new byte[]{1,2,3});}
            check(done.tryAcquire(12,TimeUnit.SECONDS));
            try(InputStream in=r.openInputStream(item)){check(in.read()==1&&in.read()==2&&in.read()==3&&in.read()==-1);}
            try(OutputStream out=r.openOutputStream(item,"wa")){out.write(4);}
            check(done.tryAcquire(12,TimeUnit.SECONDS));
            check(Arrays.equals(content.get(DocumentsContract.getDocumentId(item)),new byte[]{1,2,3,4}));
            try(OutputStream out=r.openOutputStream(item,"wt")){out.write(9);}
            check(done.tryAcquire(12,TimeUnit.SECONDS));
            try(InputStream in=r.openInputStream(item)){check(in.read()==9&&in.read()==-1);}
            check(WriteDraft.handle(context,"draftList",args,null).equals("[]"));
            check(new File(context.getNoBackupFilesDir(),"writes-"+owner).list().length==0);
            Uri copy=DocumentsContract.copyDocument(r,item,root);
            check(copy!=null&&!item.equals(copy));
            copy=DocumentsContract.renameDocument(r,copy,"renamed.txt");
            check(copy!=null);
            copy=DocumentsContract.moveDocument(r,copy,root,sub);
            check(copy!=null&&DocumentsContract.isChildDocument(r,sub,copy));
            try(InputStream in=r.openInputStream(copy)){check(in.read()==9&&in.read()==-1);}
            check(DocumentsContract.deleteDocument(r,copy));
            check(content.size()==1);
            Uri other=DocumentsContract.createDocument(r,sub,"text/plain","file.txt");
            check(other!=null&&!other.equals(item));
            ParcelFileDescriptor broken=r.openFileDescriptor(other,"w");
            broken.closeWithError("test");
            check(done.tryAcquire(12,TimeUnit.SECONDS));
            check(content.size()==1);
            Uri failed=DocumentsContract.createDocument(r,root,"text/plain","offline");
            try(OutputStream out=r.openOutputStream(failed)){out.write(42);}
            check(done.tryAcquire(12,TimeUnit.SECONDS));
            JSONArray drafts=new JSONArray(WriteDraft.handle(context,"draftList",args,null));
            check(drafts.length()==1);
            String key=drafts.getJSONObject(0).put("owner",owner).toString();
            File recovery=new File(context.getCacheDir(),"recovered");
            WriteDraft.handle(context,"draftExport",key,recovery);
            try(InputStream in=new FileInputStream(recovery)){check(in.read()==42&&in.read()==-1);}
            recovery.delete();
            WriteDraft.handle(context,"draftDelete",key,null);
            check(WriteDraft.handle(context,"draftList",args,null).equals("[]"));
            check(new File(context.getNoBackupFilesDir(),"writes-"+owner).list().length==0);
        }finally{TeleDiskProvider.clear(context,reader);}
    }

    // Exercise real Android Keystore with disposable credentials and a synthetic
    // folder grant. Never overwrite an existing session on the test device.
    private void checkSyncKeys(FolderReader folder)throws Exception{
        check(!context.getSharedPreferences("private",0).contains("body")&&!SyncPlan.exists(context));
        java.lang.reflect.Method session=TransferEngine.class.getDeclaredMethod("session",String.class,String.class);
        session.setAccessible(true);
        java.lang.reflect.Method store=SyncPlan.class.getDeclaredMethod("store",Context.class,Uri.class,JSONObject.class,boolean.class);
        store.setAccessible(true);
        Uri tree=folder.selected();
        String owner="42_7",filePass="emulator-files-only",catalogPass="emulator-index-only";
        JSONObject fields=new JSONObject().put("owner",owner).put("tree",tree.toString())
            .put("parent","/").put("path","/Sample").put("known",new JSONArray())
            .put("files",true).put("catalog",true);
        JSONObject request=new JSONObject().put("mode","auto").put("filePass",filePass).put("catalogPass",catalogPass);
        JSONObject vault=SyncKeys.seal(fields,request,null);
        String alias=vault.getString("alias");
        fields.put("vault",vault);
        java.security.KeyStore ks=java.security.KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        try{
            check(ks.getKey(alias,null).getEncoded()==null);
            check(!vault.toString().contains(filePass)&&!vault.toString().contains(catalogPass));
            session.invoke(TransferEngine.current,"remember",new JSONObject().put("owner",owner).toString());
            // Only initial URI permission acquisition is synthetic in this test.
            store.invoke(null,context,tree,fields,false);
            JSONObject checkpoint=new JSONObject(fields.toString());
            checkpoint.remove("vault");
            SyncPlan.save(context,tree,checkpoint,false,null);
            JSONObject cold=new JSONObject().put("owner",owner).put("interactive",false);
            JSONObject opened=new JSONObject(SyncPlan.restore(context,folder,cold,null));
            check(opened.getString("filePass").equals(filePass)&&opened.getString("catalogPass").equals(catalogPass));
            check(!opened.has("vault")&&!opened.has("tree"));
            try{SyncPlan.restore(context,folder,new JSONObject().put("owner","other"),null);throw new AssertionError();}
            catch(IOException expected){}
            for(String key:new String[]{"owner","tree","path","parent"}){
                JSONObject changed=new JSONObject(fields.toString()).put(key,"wrong");
                try{SyncKeys.open(context,changed,null,cold);throw new AssertionError();}
                catch(java.security.GeneralSecurityException expected){}
            }
            JSONObject bio=new JSONObject(fields.toString());
            bio.getJSONObject("vault").put("mode","bio");
            store.invoke(null,context,tree,bio,false);
            String locked=SyncPlan.restore(context,folder,cold,null);
            check(new JSONObject(locked).getBoolean("locked")&&!locked.contains("Pass"));
            try{SyncKeys.open(context,bio,null,cold);throw new AssertionError();}
            catch(java.security.GeneralSecurityException expected){}
            try{SyncPlan.save(context,tree,checkpoint.put("files",false),false,null);throw new AssertionError();}
            catch(IOException expected){}
            SyncPlan.clear(context);
            check(!ks.containsAlias(alias)&&!SyncPlan.exists(context));
            check(ks.containsAlias(TransferEngine.KEY));
        }finally{session.invoke(TransferEngine.current,"forget","");}
        check(!ks.containsAlias(TransferEngine.KEY)&&!ks.containsAlias(alias));
    }

    // Only the disposable CI emulator restarts. The second invocation runs
    // without an Activity and must recover both passwords with no prompt.
    private void prepareBoot()throws Exception{
        check(!context.getSharedPreferences("private",0).contains("body")&&!SyncPlan.exists(context));
        Uri tree=DocumentsContract.buildTreeDocumentUri("test.folder","root");
        JSONObject plan=new JSONObject().put("owner","42_7").put("tree",tree.toString())
            .put("parent","/").put("path","/Sample").put("known",new JSONArray())
            .put("files",true).put("catalog",true);
        JSONObject request=new JSONObject().put("mode","auto").put("filePass","boot-file-test")
            .put("catalogPass","boot-catalog-test");
        plan.put("vault",SyncKeys.seal(plan,request,null));
        java.lang.reflect.Method session=TransferEngine.class.getDeclaredMethod("session",String.class,String.class);
        session.setAccessible(true);
        session.invoke(TransferEngine.current,"remember",new JSONObject().put("owner","42_7").toString());
        java.lang.reflect.Method store=SyncPlan.class.getDeclaredMethod("store",Context.class,Uri.class,JSONObject.class,boolean.class);
        store.setAccessible(true);
        store.invoke(null,context,tree,plan,false);
        Class.forName("net.antoniofradique.teledisk.SyncWorker").getDeclaredMethod("schedule",Context.class,JSONObject.class).invoke(null,context,new JSONObject());
        android.app.job.JobScheduler scheduler=context.getSystemService(android.app.job.JobScheduler.class);
        for(int i=0;i<100;i++){
            // WorkManager 2.10 schedules in a dedicated namespace on API 34+.
            Collection<List<android.app.job.JobInfo>> queues=Build.VERSION.SDK_INT>=34?
                scheduler.getPendingJobsInAllNamespaces().values():Collections.singleton(scheduler.getAllPendingJobs());
            for(List<android.app.job.JobInfo> queue:queues)
                for(android.app.job.JobInfo info:queue)
                    if(info.getService().getClassName().endsWith("SystemJobService"))return;
            Thread.sleep(100);
        }
        throw new AssertionError("Missing periodic job");
    }

    private void checkFolder() throws Exception {
        File local=new File(context.getCacheDir(),"source.tmp");
        try(FileOutputStream out=new FileOutputStream(local)){out.write(new byte[]{1,2,3,4});}
        ContentProvider mock=new ContentProvider(){
            public boolean onCreate(){return true;}
            public String getType(Uri u){return "application/octet-stream";}
            public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
            public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
            public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
            public Cursor query(Uri u,String[] p,String sel,String[] args,String sort){
                MatrixCursor c=new MatrixCursor(p);
                if(p.length==1)c.addRow(new Object[]{"Sample"});
                else{
                    c.addRow(new Object[]{"1","test.bin","application/octet-stream",4,1});
                    c.addRow(new Object[]{"2",".private","application/octet-stream",4,1});
                }
                return c;
            }
            public ParcelFileDescriptor openFile(Uri u,String mode) throws FileNotFoundException{
                return ParcelFileDescriptor.open(local,ParcelFileDescriptor.MODE_READ_ONLY);
            }
        };
        FolderReader folder=new FolderReader(ContentResolver.wrap(mock));
        try{
            if(phase.equals("restore")){
                JSONObject cold=new JSONObject().put("owner","42_7").put("interactive",false);
                JSONObject restored=new JSONObject(SyncPlan.restore(context,folder,cold,null));
                check(restored.getString("filePass").equals("boot-file-test"));
                check(restored.getString("catalogPass").equals("boot-catalog-test"));
                check(new JSONArray(folder.scan()).length()==1);
                Class.forName("net.antoniofradique.teledisk.SyncWorker").getDeclaredMethod("cancel",Context.class).invoke(null,context);
                SyncPlan.clear(context);
                return;
            }
            Uri tree=DocumentsContract.buildTreeDocumentUri("test.folder","root");
            BatchTree batch=new BatchTree(ContentResolver.wrap(mock));
            check(new JSONObject(batch.choose(tree)).getJSONArray("items").length()==2);
            JSONArray selection=new JSONArray(batch.scan(new JSONArray().put("1").toString()));
            check(selection.length()==1&&selection.getJSONObject(0).getString("path").equals("test.bin"));
            check(batch.read(new JSONObject().put("id",0).put("offset",0).put("count",4).put("end",true).toString()).equals("AQIDBA=="));
            try{batch.remove(new JSONArray().put("wrong hash").toString());throw new AssertionError();}
            catch(IOException expected){check(local.length()==4);}
            batch.clear();
            check(folder.choose(tree).equals("Sample"));
            check(new JSONArray(folder.scan()).length()==1);
            String b=folder.read("{\"id\":0,\"count\":4,\"offset\":0,\"end\":true}");
            check(Arrays.equals(Base64.decode(b,Base64.DEFAULT),new byte[]{1,2,3,4}));
            String first=folder.read("{\"id\":0,\"count\":3,\"offset\":0,\"end\":false}");
            String last=folder.read("{\"id\":0,\"count\":1,\"offset\":3,\"end\":true}");
            check(Arrays.equals(Base64.decode(first,Base64.DEFAULT),new byte[]{1,2,3}));
            check(Arrays.equals(Base64.decode(last,Base64.DEFAULT),new byte[]{4}));
            checkSyncKeys(folder);
            java.lang.reflect.Field field=TransferEngine.class.getDeclaredField("folders");
            field.setAccessible(true);
            field.set(TransferEngine.current,folder);
            Intent result=new Intent().setData(DocumentsContract.buildTreeDocumentUri("test.folder","root"));
            ActivityMonitor picker=addMonitor(new IntentFilter(Intent.ACTION_OPEN_DOCUMENT_TREE),
                new ActivityResult(Activity.RESULT_OK,result),true);
            try{
                js("document.querySelector('#sync').click()");
                until("document.querySelector('#dialog [name=encrypt]')");
                js("document.querySelector('#dialog .primary').click()");
                until("document.querySelector('#sync.danger') && document.querySelector('#progress').hidden");
            }finally{removeMonitor(picker);}
            check("1".equals(js("window.lastByte")));
            try{
                shell("input keyevent KEYCODE_SLEEP");
                Thread.sleep(1000);
                PowerManager power=context.getSystemService(PowerManager.class);
                check(!power.isInteractive());
                try(FileOutputStream out=new FileOutputStream(local)){out.write(new byte[]{8,7,6,5});}
                CompletableFuture<String> receipt=new CompletableFuture<>();
                runOnMainSync(()->TransferEngine.current.scheduled(receipt));
                String outcome=receipt.get(30,TimeUnit.SECONDS);
                if(!"ok".equals(outcome))throw new AssertionError(outcome+" "+js("document.body.innerText.slice(-250)"));
                check(!power.isInteractive());
                check("8".equals(js("window.lastByte")));
            }finally{shell("input keyevent KEYCODE_WAKEUP");shell("wm dismiss-keyguard");}
            js("document.querySelector('#sync').click()");
            until("document.querySelector('#sync:not(.danger)') && document.querySelector('#progress').hidden");
        }finally{folder.clear();local.delete();}
    }

    private void checkPreview(Activity a,String kind) throws Exception {
        File f=new File(context.getCacheDir(),"preview.tmp");
        try(FileOutputStream out=new FileOutputStream(f)){
            if(kind.equals("image")){
                Bitmap b=Bitmap.createBitmap(8,8,Bitmap.Config.ARGB_8888);
                b.compress(Bitmap.CompressFormat.PNG,100,out);b.recycle();
            }else {PdfDocument doc=new PdfDocument();try{
                for(int i=1;i<=2;i++){
                    PdfDocument.Page p=doc.startPage(new PdfDocument.PageInfo.Builder(100,100,i).create());
                    p.getCanvas().drawColor(Color.WHITE);
                    doc.finishPage(p);
                }
                doc.writeTo(out);}finally{doc.close();}
            }
        }
        JSONObject options=new JSONObject().put("kind",kind).put("name","test")
            .put("previous","Back").put("next","Next").put("back","Close");
        ExecutorService worker=Executors.newSingleThreadExecutor();
        CompletableFuture<Boolean> done=new CompletableFuture<>();
        FutureTask<Preview> create=new FutureTask<>(()->new Preview(a,worker,f,done::complete));
        runOnMainSync(create);
        Preview preview=create.get();
        try{
            runOnMainSync(()->{try{preview.show(options);}catch(Exception e){done.completeExceptionally(e);}});
            worker.submit(()->{}).get(15,TimeUnit.SECONDS);
            waitForIdleSync();
            runOnMainSync(preview::dismiss);
            check(done.get(10,TimeUnit.SECONDS));
        }finally{worker.shutdown();f.delete();}
    }
}
