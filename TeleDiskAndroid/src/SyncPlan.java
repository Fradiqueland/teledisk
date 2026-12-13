package net.antoniofradique.teledisk;

import android.content.*;
import android.net.*;
import android.os.BatteryManager;
import android.util.AtomicFile;
import java.io.*;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// An optional persisted watch is scoped to the saved Telegram session key.
// Protected watches carry a second authenticated envelope for the sync secrets.
final class SyncPlan {
    private static AtomicFile file(Context c){return new AtomicFile(new File(c.getNoBackupFilesDir(),"folder.plan"));}
    static boolean exists(Context c){return file(c).getBaseFile().exists();}
    static String condition(Context c,boolean folder)throws Exception{
        ConnectivityManager cm=c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities caps=cm.getNetworkCapabilities(cm.getActiveNetwork());
        if(caps==null||!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))return "offline";
        JSONObject config=config(c);
        if(folder&&config.optBoolean("wifi",true)&&!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))return "wifi";
        if(folder&&config.optBoolean("charging")&&!c.getSystemService(BatteryManager.class).isCharging())return "charging";
        return "";
    }
    static JSONObject config(Context c)throws Exception{
        return new JSONObject(c.getSharedPreferences("settings",0).getString("transfer","{}"));
    }
    private static Cipher cipher(int mode,byte[] iv)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        java.security.Key key=ks.getKey(TransferEngine.KEY,null);
        if(iv==null)cipher.init(mode,key);
        else cipher.init(mode,key,new GCMParameterSpec(128,iv));
        cipher.updateAAD("TeleDisk.folder.1".getBytes("UTF-8"));
        return cipher;
    }
    // Routine checkpoints may update fingerprints, never secrets or their scope.
    // 0.4.0 watches have no vault and default to an unencrypted folder.
    static void save(Context c,Uri tree,JSONObject plan,boolean enroll,MainActivity host)throws Exception{
        if(tree==null||!c.getSharedPreferences("private",0).contains("body"))throw new IOException();
        JSONObject safe=new JSONObject().put("tree",tree.toString()).put("owner",plan.getString("owner"))
            .put("parent",plan.getString("parent")).put("path",plan.getString("path"))
            .put("files",plan.getBoolean("files")).put("catalog",plan.getBoolean("catalog"))
            .put("known",plan.getJSONArray("known"));
        JSONObject previous=exists(c)?load(c):null;
        if(previous!=null){
            for(String field:new String[]{"owner","parent","path","tree"})
                if(!previous.getString(field).equals(safe.getString(field)))throw new IOException();
            for(String flag:new String[]{"files","catalog"})
                if(previous.optBoolean(flag)!=safe.getBoolean(flag))throw new IOException();
        }
        JSONObject vault=previous==null?null:previous.optJSONObject("vault");
        if(enroll){
            // The user may lock the screen during the initial copy after opting in.
            // Only biometric enrollment needs the activity to remain visible.
            if(host==null||("bio".equals(plan.optString("mode"))&&!host.visible))throw new IOException();
            vault=SyncKeys.seal(safe,plan,host);
        }
        if((vault!=null)!=(safe.getBoolean("files")||safe.getBoolean("catalog")))throw new IOException();
        if(vault!=null)safe.put("vault",vault);
        boolean committed=false;
        try{
            store(c,tree,safe,previous==null);
            committed=true;
        }finally{
            if(enroll){
                if(committed)SyncKeys.removeExcept(vault.getString("alias"));
                else SyncKeys.remove(vault.getString("alias"));
            }
        }
    }
    private static void store(Context c,Uri tree,JSONObject safe,boolean first)throws Exception{
        Cipher enc=cipher(Cipher.ENCRYPT_MODE,null);
        byte[] body=enc.doFinal(safe.toString().getBytes("UTF-8"));
        if(body.length>16*1024*1024)throw new IOException();
        if(first)c.getContentResolver().takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION);
        AtomicFile f=file(c);
        FileOutputStream out=null;
        try{
            out=f.startWrite();out.write(enc.getIV());out.write(body);f.finishWrite(out);
        }catch(IOException error){
            f.failWrite(out);
            if(first)release(c,tree);
            throw error;
        }
    }
    static String restore(Context c,FolderReader folders,JSONObject request,MainActivity host)throws Exception{
        if(!exists(c))return "";
        JSONObject plan=load(c);
        if(!plan.getString("owner").equals(request.getString("owner")))throw new IOException();
        JSONObject vault=plan.optJSONObject("vault");
        if((vault!=null)!=(plan.optBoolean("files")||plan.optBoolean("catalog")))throw new IOException();
        if(vault!=null){
            String mode=vault.getString("mode");
            if(mode.equals("bio")&&!request.optBoolean("interactive"))return new JSONObject().put("locked",true).toString();
            JSONObject secrets=SyncKeys.open(c,plan,host,request);
            plan.put("filePass",secrets.getString("files")).put("catalogPass",secrets.getString("catalog"));
            plan.put("mode",mode);
            plan.remove("vault");
        }
        folders.choose(Uri.parse(plan.getString("tree")));
        plan.remove("tree");
        return plan.toString();
    }
    static JSONObject load(Context c)throws Exception{
        byte[] bytes=file(c).readFully();
        byte[] iv=java.util.Arrays.copyOf(bytes,12);
        Cipher dec=cipher(Cipher.DECRYPT_MODE,iv);
        return new JSONObject(new String(dec.doFinal(bytes,12,bytes.length-12),"UTF-8"));
    }
    static void clear(Context c)throws Exception{
        file(c).delete();
        SyncKeys.removeExcept(null);
        for(UriPermission grant:c.getContentResolver().getPersistedUriPermissions())
            if(grant.isReadPermission()&&android.provider.DocumentsContract.isTreeUri(grant.getUri()))release(c,grant.getUri());
    }
    private static void release(Context c,Uri uri){
        try{c.getContentResolver().releasePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}
        catch(SecurityException ignored){}
    }
}
