package net.antoniofradique.teledisk;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import androidx.core.content.FileProvider;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// An explicit tap authorizes only the exact stable APK shown to the user.
final class ApkUpdate {
    static final String APK="https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk";
    private static final int LIMIT=96*1024*1024;
    private static void require(boolean ok) throws IOException {
        if(!ok)throw new IOException("update");
    }
    static boolean trustedRedirect(URL u){
        return "https".equals(u.getProtocol()) && u.getUserInfo()==null && u.getPort()==-1 &&
            "release-assets.githubusercontent.com".equals(u.getHost()) &&
            u.getPath().startsWith("/github-production-release-asset/");
    }
    static void validate(Context app,File file,String version) throws Exception {
        validate(app,file,version,0);
    }
    static void validate(Context app,File file,String version,long expectedCode) throws Exception {
        PackageManager pm=app.getPackageManager();
        PackageInfo own=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
        PackageInfo next=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
        require(next!=null && own.packageName.equals(next.packageName) &&
            version.equals(next.versionName) && next.getLongVersionCode()>own.getLongVersionCode() &&
            (expectedCode==0 || next.getLongVersionCode()==expectedCode) &&
            own.signingInfo!=null && next.signingInfo!=null &&
            own.signingInfo.getApkContentsSigners().length>0 &&
            Arrays.equals(next.signingInfo.getApkContentsSigners(),own.signingInfo.getApkContentsSigners()));
    }
    private static void download(File file,String expected) throws Exception {
        URL url=new URL(APK);
        for(int hop=0;hop<=1;hop++){
            HttpsURLConnection http=(HttpsURLConnection)url.openConnection();
            http.setInstanceFollowRedirects(false);
            http.setConnectTimeout(12000);
            http.setReadTimeout(20000);
            http.setRequestProperty("User-Agent","TeleDisk-Android");
            http.setRequestProperty("Accept-Encoding","identity");
            try{
                int code=http.getResponseCode();
                if(hop==0 && (code==302||code==301||code==307||code==308)){
                    url=new URL(http.getHeaderField("Location"));
                    require(trustedRedirect(url));
                    continue;
                }
                long length=http.getContentLengthLong();
                require(code==200 && length<=LIMIT);
                MessageDigest hash=MessageDigest.getInstance("SHA-256");
                int total=0;
                try(InputStream input=http.getInputStream();FileOutputStream output=new FileOutputStream(file)){
                    byte[] buf=new byte[65536];
                    for(int n;(n=input.read(buf))!=-1;){
                        total+=n;
                        require(total<=LIMIT && !Thread.currentThread().isInterrupted());
                        hash.update(buf,0,n);
                        output.write(buf,0,n);
                    }
                }
                require(total>0 && (length<0 || length==total));
                StringBuilder hex=new StringBuilder();
                for(byte b:hash.digest())hex.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
                require(expected.equals(hex.toString()));
                return;
            }finally{http.disconnect();}
        }
        throw new IOException("update");
    }
    static Intent prepare(Context app,String data) throws Exception {
        JSONObject request=new JSONObject(data);
        String version=request.getString("version"), digest=request.getString("digest");
        require(version.matches("[0-9]{1,9}[.][0-9]{1,9}[.][0-9]{1,9}") && digest.matches("[a-f0-9]{64}"));
        // Recheck the channel before downloading. Never accept a URL from the WebView.
        JSONObject release=new JSONObject(UpdateCheck.fetch());
        String body=release.getString("body");
        require(!release.getBoolean("draft") && !release.getBoolean("prerelease") &&
            release.getString("tag_name").equals("android-latest") && body.contains(digest) &&
            body.contains("["+version+"](https://github.com/Fradiqueland/teledisk/releases/tag/android-v"+version+")"));
        long code=request.optLong("code",0),revision=request.optLong("revision",0);
        require(code>0 && code<=2100000000L && revision>=0 && revision<code &&
            body.contains("<!-- teledisk-android code="+code+" revision="+revision+" -->"));
        boolean found=false;
        for(int i=0;i<release.getJSONArray("assets").length();i++){
            JSONObject a=release.getJSONArray("assets").getJSONObject(i);
            if("TeleDisk.apk".equals(a.optString("name")) && APK.equals(a.optString("browser_download_url")) &&
               "uploaded".equals(a.optString("state")) && ("sha256:"+digest).equals(a.optString("digest")))found=true;
        }
        require(found);
        File dir=new File(app.getCacheDir(),"apk-updates");
        require(dir.isDirectory()||dir.mkdirs());
        File tmp=File.createTempFile("verified-",".apk",dir);
        try{
            download(tmp,digest);
            validate(app,tmp,version,code);
            File apk=new File(dir,"TeleDisk.apk");
            require(tmp.renameTo(apk));
            Uri uri=FileProvider.getUriForFile(app,app.getPackageName()+".apk",apk);
            return new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }finally{tmp.delete();}
    }
}
