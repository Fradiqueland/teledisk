package net.antoniofradique.teledisk;

import android.content.*;

// Explicit immutable notification intents. Ignore controls left by a previous transfer.
public final class TransferControl extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){
        TransferEngine e=TransferEngine.current;
        String action=intent.getAction();
        if(e!=null&&e.matches(intent.getStringExtra("token"))&&
            ("cancel".equals(action)||"pause".equals(action)||"resume".equals(action)))e.control(action);
    }
}
