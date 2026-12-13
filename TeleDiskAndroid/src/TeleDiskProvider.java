package net.antoniofradique.teledisk;

import android.content.Context;
import android.database.*;
import android.os.*;
import android.os.storage.StorageManager;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.system.ErrnoException;
import android.system.OsConstants;
import android.webkit.MimeTypeMap;
import java.io.*;
import java.util.*;
import org.json.*;

// Exposed only through Android's document picker. Document IDs are random,
// session-scoped capabilities. No persistent mapping from a grant to a path.
public final class TeleDiskProvider extends DocumentsProvider {
    static final String AUTHORITY="net.antoniofradique.teledisk.documents";
    private static final String[] ROOT={Root.COLUMN_ROOT_ID,Root.COLUMN_DOCUMENT_ID,
        Root.COLUMN_TITLE,Root.COLUMN_FLAGS,Root.COLUMN_ICON};
    private static final String[] DOC={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_FLAGS,Document.COLUMN_LAST_MODIFIED};
    private static volatile Mount current;
    private static Handler handler;
    interface Reader { byte[] read(String id,long offset,int count) throws Exception; }
    private static final class Entry {
        final String id,parent,name,mime;
        final boolean directory;
        final long size,time;
        Entry(JSONObject obj) throws JSONException {
            id=obj.getString("id");parent=obj.getString("parent");name=obj.getString("name");
            directory=obj.getBoolean("dir");size=obj.optLong("size");time=obj.optLong("mtime");
            String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
            String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            mime=directory?Document.MIME_TYPE_DIR:type==null?"application/octet-stream":type;
        }
    }
    private static final class Mount {
        final Reader reader;
        final Map<String,Entry> entries=new LinkedHashMap<>();
        String root;
        Mount(String data,Reader r) throws JSONException {
            reader=r;
            JSONArray all=new JSONArray(data);
            for(int i=0;i<all.length();i++){
                Entry e=new Entry(all.getJSONObject(i));
                entries.put(e.id,e);
                if(e.parent.isEmpty())root=e.id;
            }
            if(root==null)throw new JSONException("root");
        }
    }
    static void publish(Context context,String data,Reader reader) throws JSONException {
        current=new Mount(data,reader);
        notifyRoots(context);
    }
    static void clear(Context context,Reader reader){
        Mount m=current;
        if(m!=null && m.reader==reader){current=null;notifyRoots(context);}
    }
    private static void notifyRoots(Context context){
        context.getContentResolver().notifyChange(DocumentsContract.buildRootsUri(AUTHORITY),null);
    }
    private static synchronized Handler reads(){
        if(handler==null){
            HandlerThread thread=new HandlerThread("TeleDisk range reads");
            thread.start();handler=new Handler(thread.getLooper());
        }
        return handler;
    }
    @Override public boolean onCreate(){return true;}
    @Override public Cursor queryRoots(String[] projection){
        MatrixCursor c=new MatrixCursor(projection==null?ROOT:projection);
        Mount m=current;
        if(m!=null)c.newRow().add(Root.COLUMN_ROOT_ID,m.root).add(Root.COLUMN_DOCUMENT_ID,m.root)
            .add(Root.COLUMN_TITLE,"TeleDisk").add(Root.COLUMN_FLAGS,0)
            .add(Root.COLUMN_ICON,getContext().getApplicationInfo().icon);
        c.setNotificationUri(getContext().getContentResolver(),DocumentsContract.buildRootsUri(AUTHORITY));
        return c;
    }
    private static Entry find(Mount m,String id) throws FileNotFoundException {
        Entry e=m==null?null:m.entries.get(id);
        if(e==null)throw new FileNotFoundException();
        return e;
    }
    private static void add(MatrixCursor c,Entry e){
        c.newRow().add(Document.COLUMN_DOCUMENT_ID,e.id).add(Document.COLUMN_DISPLAY_NAME,e.name)
            .add(Document.COLUMN_MIME_TYPE,e.mime).add(Document.COLUMN_SIZE,e.directory?null:e.size)
            .add(Document.COLUMN_FLAGS,0).add(Document.COLUMN_LAST_MODIFIED,e.time);
    }
    @Override public Cursor queryDocument(String id,String[] projection) throws FileNotFoundException {
        MatrixCursor c=new MatrixCursor(projection==null?DOC:projection);
        add(c,find(current,id));return c;
    }
    @Override public Cursor queryChildDocuments(String parent,String[] projection,String sort) throws FileNotFoundException {
        Mount m=current;
        if(!find(m,parent).directory)throw new FileNotFoundException();
        MatrixCursor c=new MatrixCursor(projection==null?DOC:projection);
        for(Entry e:m.entries.values())if(parent.equals(e.parent))add(c,e);
        return c;
    }
    @Override public ParcelFileDescriptor openDocument(String id,String mode,CancellationSignal signal) throws FileNotFoundException {
        Mount m=current;
        Entry e=find(m,id);
        if(!"r".equals(mode)||e.directory)throw new FileNotFoundException();
        if(signal!=null)signal.throwIfCanceled();
        try{
            return getContext().getSystemService(StorageManager.class).openProxyFileDescriptor(
                ParcelFileDescriptor.MODE_READ_ONLY,new ProxyFileDescriptorCallback(){
                    @Override public long onGetSize(){return e.size;}
                    @Override public int onRead(long offset,int count,byte[] bytes) throws ErrnoException {
                        if(offset>=e.size||count==0)return 0;
                        try{
                            Mount live=current;
                            if(live==null||live.reader!=m.reader||!live.entries.containsKey(id))throw new IOException();
                            int want=(int)Math.min(Math.min(count,131072),e.size-offset);
                            byte[] data=live.reader.read(id,offset,want);
                            if(data.length!=want || current==null || !current.entries.containsKey(id))throw new IOException();
                            System.arraycopy(data,0,bytes,0,data.length);
                            return data.length;
                        }catch(Exception ex){throw new ErrnoException("read",OsConstants.EIO);}
                    }
                    @Override public void onRelease(){}
                },reads());
        }catch(IOException e1){throw new FileNotFoundException();}
    }
}
