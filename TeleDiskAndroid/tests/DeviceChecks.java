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
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            context=getTargetContext();
            checkDrive();
            checkFolder();
            Intent open=new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity a=startActivitySync(open);
            checkPreview(a,"image");
            checkPreview(a,"pdf");
            runOnMainSync(a::finish);
            result.putString("result","NATIVE_CHECKS_OK");
            finish(Activity.RESULT_OK,result);
        }catch(Throwable failure){
            result.putString("error",android.util.Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED,result);
        }
    }

    private void checkDrive() throws Exception {
        byte[] source=new byte[1048583];
        new Random(9).nextBytes(source);
        TeleDiskProvider.Reader reader=(id,offset,n)->Arrays.copyOfRange(source,(int)offset,(int)offset+n);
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
            check(folder.choose(DocumentsContract.buildTreeDocumentUri("test.folder","root")).equals("Sample"));
            check(new JSONArray(folder.scan()).length()==1);
            String b=folder.read("{\"id\":0,\"count\":4,\"offset\":0,\"end\":true}");
            check(Arrays.equals(Base64.decode(b,Base64.DEFAULT),new byte[]{1,2,3,4}));
            String first=folder.read("{\"id\":0,\"count\":3,\"offset\":0,\"end\":false}");
            String last=folder.read("{\"id\":0,\"count\":1,\"offset\":3,\"end\":true}");
            check(Arrays.equals(Base64.decode(first,Base64.DEFAULT),new byte[]{1,2,3}));
            check(Arrays.equals(Base64.decode(last,Base64.DEFAULT),new byte[]{4}));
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
