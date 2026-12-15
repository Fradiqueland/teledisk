package net.antoniofradique.teledisk;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.util.*;

// A temporary, read-only tree grant. Only handles returned by the current scan
// can be read. Never accept a path or a content URI from the WebView.
final class FolderReader {
    private final ContentResolver resolver;
    private Uri tree;
    private final List<Uri> files = new ArrayList<>();
    private InputStream stream;
    private long position;
    private int current = -1;
    private final byte[] buffer = new byte[196608];

    Uri selected(){return tree;}
    FolderReader(ContentResolver resolver) { this.resolver=resolver; }

    String choose(Uri uri) throws Exception {
        clear();
        if (uri==null || !"content".equals(uri.getScheme()) || !DocumentsContract.isTreeUri(uri)
                || TeleDiskProvider.AUTHORITY.equals(uri.getAuthority())) throw new IOException();
        String root=DocumentsContract.getTreeDocumentId(uri);
        Uri doc=DocumentsContract.buildDocumentUriUsingTree(uri,root);
        try(Cursor c=resolver.query(doc,new String[]{Document.COLUMN_DISPLAY_NAME},null,null,null)){
            if(c==null || !c.moveToFirst())throw new IOException();
            String name=c.getString(0);
            if(name==null || name.isEmpty() || name.contains("/"))throw new IOException();
            tree=uri;
            return name;
        }
    }

    private static final String[] COLUMNS={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};

    String scan() throws Exception {
        closeStream();
        files.clear();
        JSONArray entries=new JSONArray();
        walk(DocumentsContract.getTreeDocumentId(tree),"",0,new HashSet<>(),entries);
        return entries.toString();
    }

    private void walk(String id,String prefix,int depth,Set<String> seen,JSONArray entries) throws Exception {
        if(depth>64 || !seen.add(id))throw new IOException();
        Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,id);
        try(Cursor c=resolver.query(children,COLUMNS,null,null,null)){
            if(c==null || c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING))throw new IOException();
            while(c.moveToNext()){
                String child=c.getString(0), name=c.getString(1);
                if(name==null || name.isEmpty() || name.contains("/") || entries.length()>=10000)
                    throw new IOException();
                if(name.startsWith(".") || name.startsWith("~$"))continue;
                String path=prefix+name;
                boolean dir=Document.MIME_TYPE_DIR.equals(c.getString(2));
                JSONObject item=new JSONObject().put("path",path).put("dir",dir);
                entries.put(item);
                if(dir)walk(child,path+"/",depth+1,seen,entries);
                else{
                    if(c.isNull(3) || c.getLong(3)<0)throw new IOException();
                    item.put("size",c.getLong(3)).put("mtime",c.getLong(4)).put("id",files.size());
                    files.add(DocumentsContract.buildDocumentUriUsingTree(tree,child));
                }
            }
        }
    }

    int addFile(Uri uri){files.add(uri);return files.size()-1;}
    String read(String args) throws Exception {
        JSONObject req=new JSONObject(args);
        int id=req.getInt("id"), count=req.getInt("count");
        long offset=req.getLong("offset");
        if(count<0 || count>buffer.length || offset<0)throw new IOException();
        if(offset==0){
            closeStream();
            stream=new BufferedInputStream(Objects.requireNonNull(resolver.openInputStream(files.get(id))));
            current=id;position=0;
        }
        if(stream==null || id!=current || position!=offset)throw new IOException();
        int n=0;
        while(n<count){
            int k=stream.read(buffer,n,count-n);
            if(k<=0)throw new EOFException();
            n+=k;
        }
        position+=n;
        boolean last=req.getBoolean("end");
        try{
            if(last && stream.read()!=-1)throw new IOException();
            return Base64.encodeToString(buffer,0,n,Base64.NO_WRAP);
        }finally{
            // closeStream wipes the buffer, so encode the final bytes first.
            if(last)closeStream();
        }
    }
    void closeStream(){
        if(stream!=null)try{stream.close();}catch(IOException ignored){}
        stream=null;current=-1;Arrays.fill(buffer,(byte)0);
    }
    void clear(){closeStream();tree=null;files.clear();}
}
