package net.antoniofradique.teledisk;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.*;
import android.widget.FrameLayout;

public final class MainActivity extends Activity {
    private TransferEngine engine;
    volatile boolean visible;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root=new FrameLayout(this);
        setContentView(root);
        if(android.os.Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()
                    |WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return insets;
            });
        }
        engine=TransferEngine.current;
        if(engine==null)engine=new TransferEngine(getApplicationContext());
        engine.attach(this,root);
        root.requestApplyInsets();
    }
    void notifications(){
        if(android.os.Build.VERSION.SDK_INT<33||!visible)return;
        String permission=android.Manifest.permission.POST_NOTIFICATIONS;
        if(checkSelfPermission(permission)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{permission},100);
    }
    @Override protected void onStart(){super.onStart();visible=true;engine.control("visible");}
    @Override protected void onStop(){visible=false;super.onStop();}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        engine.result(request,result,data);
    }
    @Override public void onBackPressed(){engine.back();}
    @Override protected void onDestroy(){
        engine.detach(this);
        super.onDestroy();
    }
}
