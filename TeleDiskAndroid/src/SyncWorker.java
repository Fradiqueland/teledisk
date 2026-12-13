package net.antoniofradique.teledisk;

import android.content.Context;
import android.os.*;
import androidx.work.*;
import java.util.concurrent.*;
import org.json.JSONObject;

// The scheduler, not a resident service or a WebView timer, owns periodic scans.
public final class SyncWorker extends Worker {
    private static final String NAME="TeleDisk.folder";
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final CompletableFuture<String> receipt=new CompletableFuture<>();
    public SyncWorker(Context context,WorkerParameters params){super(context,params);}
    static void schedule(Context context,JSONObject config){
        WorkManager manager=WorkManager.getInstance(context);
        if(!config.optBoolean("background",true)||!config.optBoolean("automatic",true)){
            manager.cancelUniqueWork(NAME);
            return;
        }
        Constraints limits=new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresCharging(config.optBoolean("charging")).build();
        PeriodicWorkRequest request=new PeriodicWorkRequest.Builder(SyncWorker.class,15,TimeUnit.MINUTES)
            .setInitialDelay(15,TimeUnit.MINUTES).setConstraints(limits).build();
        manager.enqueueUniquePeriodicWork(NAME,ExistingPeriodicWorkPolicy.UPDATE,request);
    }
    static void cancel(Context context){WorkManager.getInstance(context).cancelUniqueWork(NAME);}
    @Override public Result doWork(){
        Context app=getApplicationContext();
        ui.post(()->{
            if(isStopped()||receipt.isDone())return;
            TransferEngine e=TransferEngine.current;
            if(e==null&&!SyncPlan.exists(app)){receipt.complete("idle");return;}
            if(e==null)e=new TransferEngine(app);
            e.scheduled(receipt);
        });
        try{
            String result=receipt.get(9,TimeUnit.MINUTES);
            if(result.equals("idle"))cancel(app);
            return "retry".equals(result)?Result.retry():Result.success();
        }catch(Exception failure){interruptScan();return Result.retry();}
    }
    private void interruptScan(){
        if(!receipt.cancel(false))return;
        ui.post(()->{
            TransferEngine e=TransferEngine.current;
            if(e!=null&&e.scheduledJob==receipt)e.control("interrupted");
        });
    }
    @Override public void onStopped(){interruptScan();}
}
