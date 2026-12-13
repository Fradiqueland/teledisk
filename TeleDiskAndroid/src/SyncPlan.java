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
// Passwords and file contents never go into the plan or WorkManager's database.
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
    static void save(Context c,Uri tree,JSONObject plan)throws Exception{
        if(tree==null||!c.getSharedPreferences("private",0).contains("body"))throw new IOException();
        JSONObject safe=new JSONObject().put("tree",tree.toString()).put("owner",plan.getString("owner"))
            .put("parent",plan.getString("parent")).put("path",plan.getString("path"))
            .put("known",plan.getJSONArray("known"));
        Cipher enc=cipher(Cipher.ENCRYPT_MODE,null);
        byte[] body=enc.doFinal(safe.toString().getBytes("UTF-8"));
        if(body.length>16*1024*1024)throw new IOException();
        boolean first=!exists(c);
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
    static JSONObject load(Context c)throws Exception{
        byte[] bytes=file(c).readFully();
        byte[] iv=java.util.Arrays.copyOf(bytes,12);
        Cipher dec=cipher(Cipher.DECRYPT_MODE,iv);
        return new JSONObject(new String(dec.doFinal(bytes,12,bytes.length-12),"UTF-8"));
    }
    static void clear(Context c){
        file(c).delete();
        for(UriPermission grant:c.getContentResolver().getPersistedUriPermissions())
            if(grant.isReadPermission()&&android.provider.DocumentsContract.isTreeUri(grant.getUri()))release(c,grant.getUri());
    }
    private static void release(Context c,Uri uri){
        try{c.getContentResolver().releasePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}
        catch(SecurityException ignored){}
    }
}
