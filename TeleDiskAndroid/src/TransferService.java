package net.antoniofradique.teledisk;

import android.app.*;
import android.content.*;
import android.net.ConnectivityManager;
import android.net.Network;
import android.content.pm.ServiceInfo;
import android.os.*;
import org.json.JSONObject;

// Own a foreground slot only for a user-initiated transfer, never while waiting
// for the next directory scan. The OS supplies the wake lock for WorkManager jobs.
public final class TransferService extends Service {
    static final int ID=401;
    private static final String CHANNEL="transfers";
    static volatile TransferService running;
    private PowerManager.WakeLock wake;
    private final Handler timer=new Handler(Looper.getMainLooper());
    private String token;
    private ConnectivityManager.NetworkCallback connection;
    private void listen(){
        if(connection!=null)return;
        connection=new ConnectivityManager.NetworkCallback(){
            @Override public void onAvailable(Network network){
                timer.post(()->{
                    TransferEngine engine=TransferEngine.current;
                    if(engine!=null&&engine.matches(token))engine.control("online");
                });
            }
        };
        try{getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(connection);}
        catch(RuntimeException denied){connection=null;}
    }
    static Notification notification(Context c,JSONObject state,String token){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"TeleDisk",NotificationManager.IMPORTANCE_LOW));
        int flags=PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT;
        Intent launch=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification.Builder b=new Notification.Builder(c,CHANNEL)
            .setSmallIcon(R.drawable.ic_transfer).setContentTitle("TeleDisk")
            .setContentText(state.optString("label","TeleDisk"))
            .setContentIntent(PendingIntent.getActivity(c,0,launch,flags))
            .setOnlyAlertOnce(true).setOngoing(true).setCategory(Notification.CATEGORY_PROGRESS)
            .setVisibility(Notification.VISIBILITY_PRIVATE);
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if(!state.optBoolean("notify",true))return b.build();
        int percent=state.optInt("percent",-1);
        b.setProgress(100,Math.max(0,percent),percent<0);
        if(state.optBoolean("controls",true)){
            for(String action:new String[]{state.optBoolean("paused")?"resume":"pause","cancel"}){
                Intent cmd=new Intent(c,TransferControl.class).setAction(action)
                    .setData(android.net.Uri.parse("teledisk://control/"+token)).putExtra("token",token);
                b.addAction(new Notification.Action.Builder(null,state.optString(action,action),
                    PendingIntent.getBroadcast(c,0,cmd,flags)).build());
            }
        }
        return b.build();
    }
    void update(JSONObject state){
        boolean sleep=state.optBoolean("paused")||state.optBoolean("waiting");
        if(sleep&&wake.isHeld())wake.release();
        if(!sleep&&!wake.isHeld())wake.acquire(12*60*1000L);
        getSystemService(NotificationManager.class).notify(ID,notification(this,state,token));
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            TransferEngine e=TransferEngine.current;
            if(e==null||!e.matches(token)){stopSelf();return;}
            if(wake.isHeld())wake.acquire(12*60*1000L);
            timer.postDelayed(this,5*60*1000L);
        }
    };
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        TransferEngine e=TransferEngine.current;
        String id=intent==null?null:intent.getStringExtra("token");
        if(e==null||!e.matches(id)){stopSelfResult(startId);return START_NOT_STICKY;}
        token=id;
        try{
            startForeground(ID,notification(this,e.progress,id),ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            if(wake==null){
                wake=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"TeleDisk:transfer");
                wake.setReferenceCounted(false);
            }
            running=this;listen();
            update(e.progress);
            timer.removeCallbacks(tick);timer.postDelayed(tick,5*60*1000L);
        }catch(RuntimeException refused){e.control("restricted");stopSelf();}
        return START_NOT_STICKY;
    }
    @Override public void onTimeout(int startId,int type){
        TransferEngine e=TransferEngine.current;
        if(e!=null&&e.matches(token))e.control("timeout");
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
    @Override public void onDestroy(){
        if(connection!=null)getSystemService(ConnectivityManager.class).unregisterNetworkCallback(connection);
        timer.removeCallbacksAndMessages(null);
        if(wake!=null&&wake.isHeld())wake.release();
        if(running==this)running=null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
