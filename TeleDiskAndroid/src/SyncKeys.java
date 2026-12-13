package net.antoniofradique.teledisk;

import android.content.Context;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.UserManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;

// File parts and catalog messages have independent random salts. The original
// passphrases are needed to derive future keys in the shared TeleDisk format.
// Wrap them only at the user's request, independently of the session key.
final class SyncKeys {
    private static final String PREFIX="teledisk-watch-";
    private static final String AES="AES/GCM/NoPadding";
    static boolean available(Context c){
        BiometricManager manager=c.getSystemService(BiometricManager.class);
        if(manager==null)return false;
        int status=Build.VERSION.SDK_INT>=30?
            manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG):manager.canAuthenticate();
        return status==BiometricManager.BIOMETRIC_SUCCESS;
    }
    private static KeyStore store()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks;
    }
    static void remove(String alias)throws Exception{
        if(alias.startsWith(PREFIX))store().deleteEntry(alias);
    }
    static void removeExcept(String keep)throws Exception{
        KeyStore ks=store();
        for(String name:Collections.list(ks.aliases())){
            if(name.startsWith(PREFIX)&&!name.equals(keep))ks.deleteEntry(name);
        }
    }
    private static byte[] binding(JSONObject plan,String mode,String alias)throws Exception{
        return new JSONArray().put("TeleDisk.watch.1").put(mode).put(alias)
            .put(plan.getString("owner")).put(plan.getString("tree")).put(plan.getString("parent"))
            .put(plan.getString("path")).put(plan.getBoolean("files")).put(plan.getBoolean("catalog"))
            .toString().getBytes(StandardCharsets.UTF_8);
    }
    private static String encode(byte[] bytes){return Base64.encodeToString(bytes,Base64.NO_WRAP);}
    private static byte[] decode(String value){return Base64.decode(value,Base64.NO_WRAP);}
    private static void validate(JSONObject plan,JSONObject secrets)throws Exception{
        if(!plan.getBoolean("files")&&!plan.getBoolean("catalog"))throw new GeneralSecurityException();
        for(String field:new String[]{"files","catalog"}){
            String value=secrets.getString(field);
            if(plan.getBoolean(field)?value.length()<10||value.length()>4096:!value.isEmpty())
                throw new GeneralSecurityException();
        }
    }
    // Called on the engine's serialized I/O executor. Only the system dialog
    // runs on the main thread. A successful callback alone cannot unwrap data.
    private static void authorize(MainActivity host,Cipher cipher,JSONObject labels)throws Exception{
        if(host==null||!available(host))throw new GeneralSecurityException();
        CompletableFuture<Cipher> result=new CompletableFuture<>();
        CancellationSignal cancel=new CancellationSignal();
        host.runOnUiThread(()->{
            if(!host.visible||host.isDestroyed()||cancel.isCanceled()){result.cancel(false);return;}
            try{
                BiometricPrompt.Builder builder=new BiometricPrompt.Builder(host)
                    .setTitle("TeleDisk").setSubtitle(labels.getString("title"))
                    .setNegativeButton(labels.getString("cancel"),host.getMainExecutor(),(d,i)->result.cancel(false));
                if(Build.VERSION.SDK_INT>=30)builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
                builder.build().authenticate(new BiometricPrompt.CryptoObject(cipher),cancel,host.getMainExecutor(),
                    new BiometricPrompt.AuthenticationCallback(){
                        @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult success){
                            BiometricPrompt.CryptoObject obj=success.getCryptoObject();
                            result.complete(obj==null?null:obj.getCipher());
                        }
                        @Override public void onAuthenticationError(int code,CharSequence message){result.cancel(false);}
                    });
            }catch(Exception failure){result.completeExceptionally(failure);}
        });
        try{
            if(result.get(90,TimeUnit.SECONDS)!=cipher||!host.visible||host.isDestroyed())
                throw new GeneralSecurityException();
        }finally{cancel.cancel();}
    }
    static JSONObject seal(JSONObject plan,JSONObject request,MainActivity host)throws Exception{
        String mode=request.getString("mode");
        boolean bio=mode.equals("bio");
        if(!bio&&!mode.equals("auto"))throw new GeneralSecurityException();
        JSONObject secrets=new JSONObject().put("files",request.getString("filePass"))
            .put("catalog",request.getString("catalogPass"));
        validate(plan,secrets);
        String alias=PREFIX+UUID.randomUUID();
        KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true);
        if(bio){
            if(host==null||!available(host))throw new GeneralSecurityException();
            spec.setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
            if(Build.VERSION.SDK_INT>=30)spec.setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG);
            else spec.setUserAuthenticationValidityDurationSeconds(-1);
        }
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(spec.build());
        byte[] raw=secrets.toString().getBytes(StandardCharsets.UTF_8);
        try{
            Cipher enc=Cipher.getInstance(AES);
            enc.init(Cipher.ENCRYPT_MODE,gen.generateKey());
            if(bio)authorize(host,enc,request);
            enc.updateAAD(binding(plan,mode,alias));
            return new JSONObject().put("mode",mode).put("alias",alias)
                .put("iv",encode(enc.getIV())).put("body",encode(enc.doFinal(raw)));
        }catch(Exception failed){store().deleteEntry(alias);throw failed;}
        finally{Arrays.fill(raw,(byte)0);}
    }
    static JSONObject open(Context context,JSONObject plan,MainActivity host,JSONObject labels)throws Exception{
        if(!context.getSystemService(UserManager.class).isUserUnlocked())throw new GeneralSecurityException();
        JSONObject vault=plan.getJSONObject("vault");
        String alias=vault.getString("alias"),mode=vault.getString("mode");
        if(!alias.startsWith(PREFIX)||(!mode.equals("auto")&&!mode.equals("bio")))throw new GeneralSecurityException();
        if(mode.equals("bio")&&host==null)throw new GeneralSecurityException();
        Cipher dec=Cipher.getInstance(AES);
        dec.init(Cipher.DECRYPT_MODE,store().getKey(alias,null),new GCMParameterSpec(128,decode(vault.getString("iv"))));
        if(mode.equals("bio"))authorize(host,dec,labels);
        dec.updateAAD(binding(plan,mode,alias));
        byte[] raw=dec.doFinal(decode(vault.getString("body")));
        try{
            JSONObject secrets=new JSONObject(new String(raw,StandardCharsets.UTF_8));
            validate(plan,secrets);
            return secrets;
        }finally{Arrays.fill(raw,(byte)0);}
    }
}
