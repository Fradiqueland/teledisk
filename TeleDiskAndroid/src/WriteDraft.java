package net.antoniofradique.teledisk;

import android.content.Context;
import android.util.Base64;
import java.io.*;
import java.nio.file.Files;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.json.*;

// Private, non-backed-up staging. A failed transfer must survive process death.
// Only opaque tokens are used as filenames. Never use a document's display name.
final class WriteDraft {
    private static final Set<String> active=ConcurrentHashMap.newKeySet();
    final String token;
    final File data;
    private final File info;
    private static File directory(Context context,String owner) throws IOException {
        if(!owner.matches("[0-9]+_-?[0-9]+"))throw new IOException();
        File dir=new File(context.getNoBackupFilesDir(),"writes-"+owner);
        if(!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())throw new IOException();
        return dir;
    }
    private WriteDraft(File dir,String token) throws IOException {
        if(!token.matches("[a-f0-9-]{36}"))throw new IOException();
        this.token=token;
        data=new File(dir,token+".part");
        info=new File(dir,token+".name");
    }
    static WriteDraft begin(Context context,String owner,String name) throws IOException {
        WriteDraft d=new WriteDraft(directory(context,owner),UUID.randomUUID().toString());
        active.add(d.token);
        try{
            Files.write(d.info.toPath(),name.getBytes("UTF-8"));
            if(!d.data.createNewFile())throw new IOException();
            return d;
        }catch(IOException failure){d.finish(true);throw failure;}
    }
    void finish(boolean discard){
        if(discard && (data.delete()||!data.exists()))info.delete();
        active.remove(token);
    }
    static String handle(Context context,String op,String arg,File target) throws Exception {
        JSONObject req=new JSONObject(arg);
        File dir=directory(context,req.getString("owner"));
        if(op.equals("draftList")){
            JSONArray list=new JSONArray();
            File[] files=dir.listFiles();
            if(files==null)throw new IOException();
            for(File f:files)if(f.getName().endsWith(".part")){
                WriteDraft d=new WriteDraft(dir,f.getName().substring(0,36));
                if(!active.contains(d.token))list.put(new JSONObject().put("token",d.token)
                    .put("name",new String(Files.readAllBytes(d.info.toPath()),"UTF-8"))
                    .put("size",d.data.length()).put("time",d.data.lastModified()));
            }
            return list.toString();
        }
        WriteDraft d=new WriteDraft(dir,req.getString("token"));
        if(!d.data.isFile())throw new IOException();
        if(op.equals("draftRead")){
            int count=req.getInt("count");
            long offset=req.getLong("offset");
            if(!active.contains(d.token)||count<=0||count>196608||offset<0||offset>d.data.length()-count)throw new IOException();
            byte[] buf=new byte[count];
            try(RandomAccessFile file=new RandomAccessFile(d.data,"r")){
                file.seek(offset);file.readFully(buf);
            }
            return Base64.encodeToString(buf,Base64.NO_WRAP);
        }
        if(active.contains(d.token))throw new IOException();
        if(op.equals("draftExport"))Files.copy(d.data.toPath(),target.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        else if(op.equals("draftDelete")){Files.delete(d.data.toPath());d.info.delete();}
        else throw new IOException();
        return "";
    }
}
