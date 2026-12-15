package net.antoniofradique.teledisk;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import org.json.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;

// One temporary system picker grant per batch. Source documents are addressed
// only by handles from our scan. Destination parents must be newly created.
final class BatchTree {
    private static final String[] COL={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
    private final ContentResolver resolver;
    private final FolderReader reader;
    private final Map<String,Item> choices=new LinkedHashMap<>(),targets=new LinkedHashMap<>();
    private final List<Item> sources=new ArrayList<>();
    private String root;
    private static final class Item {
        final String id,parent,name,path;
        final boolean dir;
        final long size,time;
        String hash;
        Item(Cursor c,String parent,String prefix)throws Exception{
            this.parent=parent;id=c.getString(0);name=c.getString(1);
            if(id==null||id.isEmpty()||!valid(name)||c.isNull(2))throw new IOException();
            dir=Document.MIME_TYPE_DIR.equals(c.getString(2));path=prefix+name;
            size=c.isNull(3)?-1:c.getLong(3);time=Math.max(0,c.getLong(4));
        }
    }
    private static boolean valid(String name){
        return name!=null&&!name.isEmpty()&&!name.contains("/")&&!name.contains("\\")
            &&!name.equals(".")&&!name.equals("..")&&name.indexOf(0)<0;
    }
    BatchTree(ContentResolver r){resolver=r;reader=new FolderReader(r);}
    void clear(){reader.clear();root=null;choices.clear();targets.clear();sources.clear();}
    private Uri doc(String id){return DocumentsContract.buildDocumentUriUsingTree(reader.selected(),id);}
    private List<Item> children(String parent,String prefix)throws Exception{
        List<Item> items=new ArrayList<>();
        Uri uri=DocumentsContract.buildChildDocumentsUriUsingTree(reader.selected(),parent);
        try(Cursor c=resolver.query(uri,COL,null,null,null)){
            if(c==null||c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)||
                c.getExtras().containsKey(DocumentsContract.EXTRA_ERROR))throw new IOException();
            while(c.moveToNext()){
                if(items.size()>=10000)throw new IOException();
                items.add(new Item(c,parent,prefix));
            }
        }
        return items;
    }
    String choose(Uri uri)throws Exception{
        clear();
        String name=reader.choose(uri);
        root=DocumentsContract.getTreeDocumentId(uri);
        JSONArray list=new JSONArray();
        for(Item i:children(root,"")){
            if(root.equals(i.id)||choices.put(i.id,i)!=null)throw new IOException();
            list.put(new JSONObject().put("key",i.id).put("name",i.name).put("dir",i.dir));
        }
        return new JSONObject().put("name",name).put("items",list).toString();
    }
    String scan(String args)throws Exception{
        JSONArray keys=new JSONArray(args),list=new JSONArray();
        if(keys.length()==0||!sources.isEmpty())throw new IOException();
        Set<String> seen=new HashSet<>();seen.add(root);
        for(int k=0;k<keys.length();k++)visit(choices.get(keys.getString(k)),list,seen,0);
        return list.toString();
    }
    private void visit(Item i,JSONArray list,Set<String> seen,int depth)throws Exception{
        if(i==null||depth>64||sources.size()>=10000||!seen.add(i.id))throw new IOException();
        JSONObject row=new JSONObject().put("path",i.path).put("dir",i.dir);
        sources.add(i);list.put(row);
        if(i.dir){
            for(Item sub:children(i.id,i.path+"/"))visit(sub,list,seen,depth+1);
        }else{
            if(i.size<0)throw new IOException();
            row.put("size",i.size).put("mtime",i.time).put("id",reader.addFile(doc(i.id)));
        }
    }
    String read(String args)throws Exception{return reader.read(args);}
    private static String digest(InputStream input,OutputStream output)throws Exception{
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        byte[] buf=new byte[65536];
        try(InputStream in=input){
            for(int n;(n=in.read(buf))!=-1;){
                sha.update(buf,0,n);
                if(output!=null)output.write(buf,0,n);
            }
        }
        StringBuilder text=new StringBuilder();
        for(byte b:sha.digest())text.append(String.format(Locale.ROOT,"%02x",b&255));
        return text.toString();
    }
    private void check(Item i)throws Exception{
        try(Cursor c=resolver.query(doc(i.id),COL,null,null,null)){
            if(c==null||!c.moveToFirst()||!i.id.equals(c.getString(0))||!i.name.equals(c.getString(1))
                ||i.dir!=Document.MIME_TYPE_DIR.equals(c.getString(2)))throw new IOException();
        }
        if(!i.dir&&!digest(resolver.openInputStream(doc(i.id)),null).equals(i.hash))throw new IOException();
    }
    void write(String arg,File temp)throws Exception{
        JSONObject req=new JSONObject(arg);
        String path=req.getString("path");
        int slash=path.lastIndexOf('/');
        String name=path.substring(slash+1);
        boolean dir=req.getBoolean("dir");
        if(!valid(name)||targets.containsKey(path))throw new IOException();
        Item folder=slash<0?null:targets.get(path.substring(0,slash));
        if(slash>=0&&(folder==null||!folder.dir))throw new IOException();
        String parent=folder==null?root:folder.id;
        Set<String> old=new HashSet<>();old.add(root);old.add(parent);
        for(Item i:children(parent,"")){
            if(i.name.equalsIgnoreCase(name))throw new IOException();
            old.add(i.id);
        }
        String mime=dir?Document.MIME_TYPE_DIR:java.net.URLConnection.guessContentTypeFromName(name);
        Uri uri=DocumentsContract.createDocument(resolver,doc(parent),mime==null?"application/octet-stream":mime,name);
        String id=DocumentsContract.getDocumentId(Objects.requireNonNull(uri));
        if(!reader.selected().getAuthority().equals(uri.getAuthority())||old.contains(id))throw new IOException();
        Item item;
        try(Cursor c=resolver.query(doc(id),COL,null,null,null)){
            if(c==null||!c.moveToFirst())throw new IOException();
            item=new Item(c,parent,"");
            if(!item.id.equals(id)||!name.equals(item.name)||dir!=item.dir)throw new IOException();
        }
        if(!dir){
            try(OutputStream out=Objects.requireNonNull(resolver.openOutputStream(doc(id),"w"))){
                item.hash=digest(new FileInputStream(temp),out);
            }
            check(item);
        }
        targets.put(path,item);
    }
    void verifyTargets()throws Exception{
        if(targets.isEmpty())throw new IOException();
        for(Item item:targets.values())check(item);
    }
    // Validate the entire selection before removing anything. Check again at
    // deletion, bottom up, so newly added children are never recursively erased.
    void remove(String arg)throws Exception{
        JSONArray hashes=new JSONArray(arg);
        if(sources.isEmpty()||sources.size()!=hashes.length())throw new IOException();
        for(int j=0;j<sources.size();j++){
            Item i=sources.get(j);
            if(!i.dir)i.hash=hashes.getString(j);
            check(i);
        }
        for(int j=sources.size()-1;j>=0;j--){
            Item i=sources.get(j);
            boolean inside=false;
            for(Item child:children(i.parent,""))if(child.id.equals(i.id)&&child.name.equals(i.name))inside=true;
            if(!inside)throw new IOException();
            check(i);
            if(i.dir&&!children(i.id,"").isEmpty())throw new IOException();
            if(!DocumentsContract.deleteDocument(resolver,doc(i.id)))throw new IOException();
        }
        sources.clear();
    }
}
