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
import java.util.concurrent.*;
import android.net.Uri;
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
    interface Reader {
        byte[] read(String id,String revision,long offset,int count) throws Exception;
        default void release(String id){}
    }
    interface Writer {
        String send(JSONObject request) throws Exception;
        default void finished(){}
    }
    // Serialize closed files without blocking the proxy reader or the UI thread.
    private static final ExecutorService uploads=Executors.newSingleThreadExecutor();
    private static final class Session {
        final Writer writer;
        final String owner;
        final Map<String,Entry> pending=new ConcurrentHashMap<>();
        final Set<String> open=ConcurrentHashMap.newKeySet();
        Session(Writer w,String owner){writer=w;this.owner=owner;}
    }
    private static final class Entry {
        final String id,parent,name,mime,revision;
        final boolean directory,protectedChildren;
        final long size,time;
        Entry(JSONObject obj) throws JSONException {
            revision=obj.optString("revision");id=obj.getString("id");parent=obj.getString("parent");name=obj.getString("name");
            protectedChildren=obj.optBoolean("protectedChildren");directory=obj.getBoolean("dir");size=obj.optLong("size");time=obj.optLong("mtime");
            String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
            String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            mime=directory?Document.MIME_TYPE_DIR:type==null?"application/octet-stream":type;
        }
    }
    private static final class Mount {
        final Reader reader;
        final Map<String,Entry> entries=new LinkedHashMap<>();
        String root;
        Session session;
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
        publish(context,data,reader,null,"");
    }
    static synchronized void publish(Context context,String data,Reader reader,Writer writer,String owner) throws JSONException {
        Mount m=new Mount(data,reader),prev=current;
        m.session=prev!=null&&prev.reader==reader&&prev.root.equals(m.root)&&prev.session.writer==writer
            &&prev.session.owner.equals(owner)?prev.session:new Session(writer,owner);
        current=m;
        notifyPath(context,m.root);
        notifyRoots(context);
    }
    static synchronized void clear(Context context,Reader reader){
        Mount m=current;
        if(m!=null && m.reader==reader){current=null;notifyRoots(context);}
    }
    private static void notifyPath(Context c,String id){
        c.getContentResolver().notifyChange(DocumentsContract.buildChildDocumentsUri(AUTHORITY,id),null);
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
            .add(Root.COLUMN_TITLE,"TeleDisk").add(Root.COLUMN_FLAGS,Root.FLAG_SUPPORTS_IS_CHILD|(m.session.writer==null?0:Root.FLAG_SUPPORTS_CREATE))
            .add(Root.COLUMN_ICON,getContext().getApplicationInfo().icon);
        c.setNotificationUri(getContext().getContentResolver(),DocumentsContract.buildRootsUri(AUTHORITY));
        return c;
    }
    private static Entry find(Mount m,String id) throws FileNotFoundException {
        Entry e=m==null?null:m.entries.get(id);
        if(e==null&&m!=null)e=m.session.pending.get(id);
        if(e==null)throw new FileNotFoundException();
        return e;
    }
    private static void add(MatrixCursor c,Mount m,Entry e){
        int flags=m.session.writer==null?0:e.directory?Document.FLAG_DIR_SUPPORTS_CREATE:Document.FLAG_SUPPORTS_WRITE;
        if(m.session.writer!=null&&!e.parent.isEmpty()&&!e.protectedChildren&&m.entries.containsKey(e.id)){
            flags|=Document.FLAG_SUPPORTS_COPY|Document.FLAG_SUPPORTS_MOVE|
                Document.FLAG_SUPPORTS_RENAME|Document.FLAG_SUPPORTS_DELETE;
        }
        c.newRow().add(Document.COLUMN_DOCUMENT_ID,e.id).add(Document.COLUMN_DISPLAY_NAME,e.name)
            .add(Document.COLUMN_MIME_TYPE,e.mime).add(Document.COLUMN_SIZE,e.directory?null:e.size)
            .add(Document.COLUMN_FLAGS,flags).add(Document.COLUMN_LAST_MODIFIED,e.time);
    }
    @Override public Cursor queryDocument(String id,String[] projection) throws FileNotFoundException {
        MatrixCursor c=new MatrixCursor(projection==null?DOC:projection);
        Mount m=current;
        add(c,m,find(m,id));
        c.setNotificationUri(getContext().getContentResolver(),DocumentsContract.buildDocumentUri(AUTHORITY,id));
        return c;
    }
    @Override public Cursor queryChildDocuments(String parent,String[] projection,String sort) throws FileNotFoundException {
        Mount m=current;
        if(!find(m,parent).directory)throw new FileNotFoundException();
        MatrixCursor c=new MatrixCursor(projection==null?DOC:projection);
        for(Entry e:m.entries.values())if(parent.equals(e.parent))add(c,m,e);
        for(Entry e:m.session.pending.values())if(parent.equals(e.parent)&&!m.entries.containsKey(e.id))add(c,m,e);
        c.setNotificationUri(getContext().getContentResolver(),DocumentsContract.buildChildDocumentsUri(AUTHORITY,parent));
        return c;
    }
    @Override public boolean isChildDocument(String parent,String id){
        Mount m=current;
        try{
            while(!id.isEmpty()){
                id=find(m,id).parent;
                if(id.equals(parent)&&!id.isEmpty())return true;
            }
        }catch(FileNotFoundException ignored){}
        return false;
    }
    private static boolean live(Session s){
        Mount m=current;
        return m!=null&&m.session==s;
    }
    private static String uniqueName(Mount m,String parent,String name){
        Set<String> names=new HashSet<>();
        for(Entry e:m.entries.values())if(parent.equals(e.parent))names.add(e.name.toLowerCase(Locale.ROOT));
        for(Entry e:m.session.pending.values())if(parent.equals(e.parent))names.add(e.name.toLowerCase(Locale.ROOT));
        int dot=name.lastIndexOf('.');
        if(dot<1)dot=name.length();
        String candidate=name;
        for(int i=1;names.contains(candidate.toLowerCase(Locale.ROOT));i++)
            candidate=name.substring(0,dot)+" ("+i+")"+name.substring(dot);
        return candidate;
    }
    private static void validateName(String name)throws FileNotFoundException{
        if(name==null||name.trim().isEmpty()||name.length()>255||name.endsWith(".")||name.endsWith(" "))
            throw new FileNotFoundException();
        for(char ch:name.toCharArray())if(ch<32||"/\\:\"<>|?*".indexOf(ch)>=0)throw new FileNotFoundException();
    }
    private static boolean contains(Mount m,String parent,String id)throws FileNotFoundException{
        while(!id.isEmpty()){
            if(id.equals(parent))return true;
            id=find(m,id).parent;
        }
        return false;
    }
    private String mutate(String action,String id,String source,String destination,String name)throws FileNotFoundException{
        Mount before=current;
        Entry original=find(before,id);
        Session s=before.session;
        if(s.writer==null||original.parent.isEmpty()||original.protectedChildren||!before.entries.containsKey(id))
            throw new FileNotFoundException();
        synchronized(s){
            try{
                Mount m=current;
                if(m==null||m.session!=s||!find(m,id).revision.equals(original.revision))throw new IOException();
                if(source!=null&&!original.parent.equals(source))throw new IOException();
                String parent=destination==null?original.parent:destination;
                if(!find(m,parent).directory||contains(m,id,parent))throw new IOException();
                for(String busy:s.open)if(contains(m,id,busy))throw new IOException();
                for(String pending:s.pending.keySet())if(contains(m,id,pending))throw new IOException();
                if(name==null)name=original.name;
                if(action.equals("copy"))name=uniqueName(m,parent,name);
                validateName(name);
                JSONObject req=new JSONObject().put("action",action).put("id",id).put("revision",original.revision)
                    .put("parent",parent).put("source",original.parent).put("name",name);
                String receipt=s.writer.send(req);
                if(!live(s)||receipt==null||receipt.isEmpty())throw new IOException();
                if(action.equals("trash")){
                    if(!receipt.equals(id)||current.entries.containsKey(id))throw new IOException();
                }else{
                    Entry result=find(current,receipt);
                    if(!result.parent.equals(parent)||!result.name.equals(name)||result.directory!=original.directory)
                        throw new IOException();
                }
                notifyPath(getContext(),original.parent);
                if(!parent.equals(original.parent))notifyPath(getContext(),parent);
                getContext().getContentResolver().notifyChange(DocumentsContract.buildDocumentUri(AUTHORITY,id),null);
                return receipt;
            }catch(Exception failure){throw new FileNotFoundException();}
        }
    }
    @Override public String renameDocument(String id,String name)throws FileNotFoundException{
        validateName(name);
        return mutate("rename",id,null,null,name);
    }
    @Override public String copyDocument(String id,String parent)throws FileNotFoundException{
        return mutate("copy",id,null,Objects.requireNonNull(parent),null);
    }
    @Override public String moveDocument(String id,String from,String to)throws FileNotFoundException{
        return mutate("move",id,Objects.requireNonNull(from),Objects.requireNonNull(to),null);
    }
    @Override public void deleteDocument(String id)throws FileNotFoundException{
        mutate("trash",id,null,null,null);
    }
    @Override public String createDocument(String parent,String mime,String name) throws FileNotFoundException {
        Mount m=current;
        if(!find(m,parent).directory||m.session.writer==null)throw new FileNotFoundException();
        validateName(name);
        Session s=m.session;
        try{
            synchronized(s){
                if(!live(s)||!find(current,parent).directory)throw new IOException();
                name=uniqueName(current,parent,name);
                if(name.length()>255)throw new IOException();
                JSONObject req=new JSONObject().put("parent",parent).put("name",name);
                if(Document.MIME_TYPE_DIR.equals(mime)){
                    String id=s.writer.send(req.put("action","mkdir"));
                    if(!live(s)||!find(current,id).directory)throw new IOException();
                    notifyPath(getContext(),parent);
                    return id;
                }
                // Reserve an ID locally. Only a successfully closed stream starts an upload.
                String id=UUID.randomUUID().toString();
                s.pending.put(id,new Entry(req.put("dir",false).put("id",id)));
                notifyPath(getContext(),parent);
                return id;
            }
        }catch(Exception failure){throw new FileNotFoundException("Cannot create document");}
    }
    private ParcelFileDescriptor openWrite(Mount m,Entry e,String mode,CancellationSignal signal) throws FileNotFoundException {
        Session s=m.session;
        boolean fresh=!m.entries.containsKey(e.id);
        synchronized(s){
            if(!live(s)||!find(current,e.id).revision.equals(e.revision)||s.writer==null||
                !Arrays.asList("w","wt","rw","rwt","wa").contains(mode)||!s.open.add(e.id))
                throw new FileNotFoundException();
        }
        WriteDraft draft=null;
        try{
            draft=WriteDraft.begin(getContext(),s.owner,e.name);
            if(!fresh&&(mode.equals("rw")||mode.equals("wa"))){
                try(FileOutputStream out=new FileOutputStream(draft.data)){
                    for(long offset=0;offset<e.size;){
                        if(signal!=null)signal.throwIfCanceled();
                        int n=(int)Math.min(131072,e.size-offset);
                        byte[] bytes=m.reader.read(e.id,e.revision,offset,n);
                        if(bytes.length!=n)throw new IOException();
                        out.write(bytes);offset+=n;
                    }
                }finally{m.reader.release(e.id);}
            }
            if(!live(s)||!find(current,e.id).revision.equals(e.revision))throw new IOException();
            if(signal!=null)signal.throwIfCanceled();
            final WriteDraft ready=draft;
            return ParcelFileDescriptor.open(ready.data,ParcelFileDescriptor.parseMode(mode),reads(),error->{
                uploads.execute(()->{
                    boolean committed=false;
                    try{
                        if(error!=null||!live(s))return;
                        JSONObject req=new JSONObject().put("action","save").put("id",e.id).put("parent",e.parent)
                            .put("name",e.name).put("fresh",fresh).put("token",ready.token).put("size",ready.data.length());
                        committed=e.id.equals(s.writer.send(req));
                    }catch(Exception ignored){/* Retain unconfirmed data for recovery. */}
                    finally{
                        ready.finish(committed||error!=null);
                        s.open.remove(e.id);s.pending.remove(e.id);
                        notifyPath(getContext(),e.parent);
                        getContext().getContentResolver().notifyChange(DocumentsContract.buildDocumentUri(AUTHORITY,e.id),null);
                        s.writer.finished();
                    }
                });
            });
        }catch(Exception failure){
            if(draft!=null)draft.finish(true);
            s.open.remove(e.id);
            throw new FileNotFoundException("Cannot open for writing");
        }
    }
    @Override public ParcelFileDescriptor openDocument(String id,String mode,CancellationSignal signal) throws FileNotFoundException {
        Mount m=current;
        Entry e=find(m,id);
        if(e.directory)throw new FileNotFoundException();
        if(signal!=null)signal.throwIfCanceled();
        if(!"r".equals(mode))return openWrite(m,e,mode,signal);
        if(!m.entries.containsKey(id))throw new FileNotFoundException();
        try{
            return getContext().getSystemService(StorageManager.class).openProxyFileDescriptor(
                ParcelFileDescriptor.MODE_READ_ONLY,new ProxyFileDescriptorCallback(){
                    @Override public long onGetSize(){return e.size;}
                    @Override public int onRead(long offset,int count,byte[] bytes) throws ErrnoException {
                        if(offset>=e.size||count==0)return 0;
                        try{
                            Mount live=current;
                            if(live==null||live.reader!=m.reader||!find(live,id).revision.equals(e.revision))throw new IOException();
                            int want=(int)Math.min(Math.min(count,131072),e.size-offset);
                            byte[] data=live.reader.read(id,e.revision,offset,want);
                            if(data.length!=want || current==null || !find(current,id).revision.equals(e.revision))throw new IOException();
                            System.arraycopy(data,0,bytes,0,data.length);
                            return data.length;
                        }catch(Exception ex){throw new ErrnoException("read",OsConstants.EIO);}
                    }
                    @Override public void onRelease(){m.reader.release(id);}
                },reads());
        }catch(IOException e1){throw new FileNotFoundException();}
    }
}
