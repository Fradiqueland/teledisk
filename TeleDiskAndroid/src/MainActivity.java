package net.antoniofradique.teledisk;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String PAGE = ORIGIN + "/index.html";
    private static final int OPEN = 10, SAVE = 11, TREE = 12;
    private int selecting = -1;
    private FolderReader folders;
    private Preview preview;
    private final ConcurrentMap<Integer,CompletableFuture<String>> reads=new ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicInteger tickets=new java.util.concurrent.atomic.AtomicInteger();
    private final TeleDiskProvider.Reader reader=new TeleDiskProvider.Reader(){
        public byte[] read(String id,String revision,long offset,int n)throws Exception{
            return readRange(id,revision,offset,n);
        }
        public void release(String id){
            runOnUiThread(()->{if(port!=null)port.postMessage(new WebMessage("release:"+id));});
        }
    };

    private final TeleDiskProvider.Writer writer=new TeleDiskProvider.Writer(){
        public String send(JSONObject request)throws Exception{
            return requestPage("provider",request,request.getString("action").equals("mkdir")?45:3600);
        }
        public void finished(){
            runOnUiThread(()->{if(port!=null)port.postMessage(new WebMessage("drafts"));});
        }
    };
    private byte[] readRange(String document,String revision,long offset,int count) throws Exception {
        JSONObject request=new JSONObject().put("id",document).put("revision",revision).put("offset",offset).put("count",count);
        return Base64.decode(requestPage("read",request,30),Base64.DEFAULT);
    }
    private String requestPage(String topic,JSONObject payload,long seconds) throws Exception {
        int ticket=tickets.incrementAndGet();
        CompletableFuture<String> future=new CompletableFuture<>();
        reads.put(ticket,future);
        try{
            String request=payload.put("ticket",ticket).toString();
            runOnUiThread(()->{
                if(port==null || !reads.containsKey(ticket)){future.cancel(false);return;}
                port.postMessage(new WebMessage(topic+":"+request));
            });
            return future.get(seconds,TimeUnit.SECONDS);
        }finally{reads.remove(ticket);}
    }

    private void unmount(){
        TeleDiskProvider.clear(this,reader);
        for(CompletableFuture<String> request:reads.values())request.cancel(false);
    }

    private static final String KEY = "teledisk-session";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService updates = Executors.newSingleThreadExecutor();
    private WebView web;
    private WebMessagePort port;
    private ValueCallback<Uri[]> chooser;
    private File temp;
    private OutputStream pending;
    private int saving = -1;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }
        folders=new FolderReader(getContentResolver());
        temp = new File(getCacheDir(),"download.part");
        temp.delete();
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // Remember the UI language across launches.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                if(r.isForMainFrame() && r.hasGesture()) browse(r.getUrl());
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                Uri u=r.getUrl();
                String path=u.getPath();
                if (path!=null && u.toString().equals(ORIGIN+path)
                        && path.matches("/(?:assets/)?[a-zA-Z0-9._-]+") && !path.contains("..")) {
                    String mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(path.substring(path.lastIndexOf('.')+1));
                    if(path.endsWith(".js")) mime="application/javascript";
                    if(path.endsWith(".wasm")) mime="application/wasm";
                    if(path.endsWith(".woff2")) mime="font/woff2";
                    try {
                        return new WebResourceResponse(mime,"UTF-8",getAssets().open(path.substring(1)));
                    } catch(IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",null,null);
            }
            @Override public void onPageFinished(WebView w,String url) {
                if(!PAGE.equals(url) || port!=null) return;
                WebMessagePort[] pair=w.createWebMessageChannel();
                port=pair[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                    @Override public void onMessage(WebMessagePort p,WebMessage m){
                        if(!isDestroyed() && PAGE.equals(web.getUrl())) dispatch(m.getData());
                    }
                });
                w.postWebMessage(new WebMessage("teleDisk",new WebMessagePort[]{pair[1]}),Uri.parse(ORIGIN));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(chooser!=null || !PAGE.equals(w.getUrl())) return false;
                chooser=cb;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),OPEN);
                } catch(Exception e){ chooser=null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.loadUrl(PAGE);
    }

    private boolean browse(Uri uri){
        String host=uri.getHost();
        if(!"https".equals(uri.getScheme()) || host==null || uri.getUserInfo()!=null
                || uri.getPort()!=-1 || !Arrays.asList("my.telegram.org","antoniofradique.net",
                "teledisk.antoniofradique.net","github.com").contains(host.toLowerCase(Locale.ROOT))) return false;
        try {startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)); return true;}
        catch(Exception e){return false;}
    }

    private void reply(int id,boolean ok,String data){
        runOnUiThread(()->{
            if(port!=null) port.postMessage(new WebMessage(id+":"+(ok?"ok":"error")+":"+data));
        });
    }

    private void dispatch(String message){
        try {
            JSONObject m=new JSONObject(message);
            int id=m.getInt("id");
            String op=m.getString("op"), arg=m.optString("data","");
            if(op.equals("range")){
                CompletableFuture<String> request=reads.get(id);
                if(request!=null)request.complete(arg);
                return;
            }
            if(op.equals("unmount")){unmount();reply(id,true,"");return;}
            if(op.equals("link")){ reply(id,browse(Uri.parse(arg)),""); return; }
            if(op.equals("exit")){ moveTaskToBack(true); return; }
            if(op.equals("update")){
                updates.execute(()->{
                    try{reply(id,true,UpdateCheck.fetch());}
                    catch(IOException | RuntimeException e){reply(id,false,"update");}
                });
                return;
            }
            if(op.equals("tree")){
                if(selecting!=-1){reply(id,false,"busy");return;}
                selecting=id;
                try{
                    Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(picker,TREE);
                }catch(Exception e){selecting=-1;reply(id,false,"tree");}
                return;
            }
            if(op.equals("preview")){
                try{
                    preview=new Preview(this,worker,temp,ok->{preview=null;reply(id,ok,ok?"":"streamUnavailable");});
                    preview.show(new JSONObject(arg));
                }catch(Exception e){if(preview!=null)preview.dismiss();preview=null;reply(id,false,"streamUnavailable");}
                return;
            }
            if(op.equals("draftList")||op.equals("draftRead")||op.equals("draftDelete")||op.equals("draftExport")){
                worker.execute(()->{
                    try{reply(id,true,WriteDraft.handle(this,op,arg,temp));}
                    catch(Exception failure){reply(id,false,"save");}
                });
                return;
            }
            if(saving!=-1){reply(id,false,"busy");return;}
            if(op.equals("save")){
                saving=id;
                try{
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE,arg.replace('/','_')),SAVE);
                }catch(Exception e){saving=-1;reply(id,false,"save");}
                return;
            }
            worker.execute(()->{
                try {
                    String result="";
                    switch(op){
                        case "mount":
                            if(isDestroyed())throw new IOException();
                            JSONObject mount=new JSONObject(arg);
                            TeleDiskProvider.publish(this,mount.getJSONArray("rows").toString(),reader,
                                mount.getBoolean("write")?writer:null,mount.getString("owner"));
                            if(isDestroyed())unmount();
                            break;
                        case "treeScan":result=folders.scan();break;
                        case "treeRead":result=folders.read(arg);break;
                        case "treeClose":folders.clear();break;
                        case "remember": case "resume": case "forget": result=session(op,arg); break;
                        case "begin":
                            clearTemp();
                            pending=new BufferedOutputStream(new FileOutputStream(temp));
                            break;
                        case "write":
                            if(pending==null || arg.length()>400000)throw new IOException();
                            pending.write(Base64.decode(arg,Base64.DEFAULT)); break;
                        case "ready": pending.close();pending=null;break;
                        case "discard": clearTemp();break;
                        default: throw new IllegalArgumentException();
                    }
                    reply(id,true,result);
                }catch(Exception e){clearTemp();reply(id,false,op);}
            });
        }catch(Exception ignored){}
    }

    // Only the optional Telegram authorization is persisted. File and catalog passwords stay in memory.
    private String session(String op,String arg)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        android.content.SharedPreferences prefs=getSharedPreferences("private",MODE_PRIVATE);
        if(op.equals("forget")){
            prefs.edit().clear().commit();
            store.deleteEntry(KEY);
            return "";
        }
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        if(op.equals("resume")){
            if(!prefs.contains("body"))return "";
            byte[] iv=Base64.decode(prefs.getString("iv",""),Base64.DEFAULT);
            cipher.init(Cipher.DECRYPT_MODE,store.getKey(KEY,null),new GCMParameterSpec(128,iv));
            return new String(cipher.doFinal(Base64.decode(prefs.getString("body",""),Base64.DEFAULT)),"UTF-8");
        }
        KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build());
        cipher.init(Cipher.ENCRYPT_MODE,g.generateKey());
        byte[] body=cipher.doFinal(arg.getBytes("UTF-8"));
        if(!prefs.edit().putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP))
            .putString("body",Base64.encodeToString(body,Base64.NO_WRAP)).commit()) throw new IOException();
        return "";
    }

    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==TREE && selecting!=-1){
            int id=selecting;selecting=-1;
            Uri uri=data==null?null:data.getData();
            if(result!=RESULT_OK || uri==null){reply(id,false,"cancelled");return;}
            worker.execute(()->{
                try{reply(id,true,folders.choose(uri));}
                catch(Exception e){reply(id,false,"tree");}
            });
        }else if(request==OPEN && chooser!=null){
            List<Uri> uris=new ArrayList<>();
            if(result==RESULT_OK && data!=null){
                if(data.getClipData()!=null){
                    for(int i=0;i<data.getClipData().getItemCount();i++)
                        uris.add(data.getClipData().getItemAt(i).getUri());
                }else uris.add(data.getData());
            }
            uris.removeIf(u->u==null || !"content".equals(u.getScheme()));
            ValueCallback<Uri[]> cb=chooser;chooser=null;
            cb.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));
        }else if(request==SAVE && saving!=-1){
            int id=saving;saving=-1;
            Uri uri=data==null?null:data.getData();
            worker.execute(()->{
                try{
                    if(result!=RESULT_OK || uri==null || !"content".equals(uri.getScheme())){
                        reply(id,false,"cancelled");return;
                    }
                    try(InputStream in=new FileInputStream(temp);
                        OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                        byte[] buf=new byte[65536];int n;
                        while((n=in.read(buf))!=-1)out.write(buf,0,n);
                    }
                    reply(id,true,"");
                }catch(Exception e){reply(id,false,"save");}
                finally{clearTemp();}
            });
        }
    }

    private void clearTemp(){
        if(pending!=null)try{pending.close();}catch(IOException ignored){}
        pending=null;temp.delete();
    }
    @Override public void onBackPressed(){web.evaluateJavascript("window.goBack?.()",null);}
    @Override protected void onDestroy(){
        unmount();
        if(preview!=null)preview.dismiss();
        if(port!=null){port.close();port=null;}
        worker.execute(folders::clear);
        worker.execute(this::clearTemp);worker.shutdown();
        updates.shutdownNow();
        web.destroy();super.onDestroy();
    }
}
