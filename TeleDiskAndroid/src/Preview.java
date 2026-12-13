package net.antoniofradique.teledisk;

import android.app.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.function.Consumer;
import org.json.JSONObject;

// Show a verified temporary file inside the app, without handing its URI to another app.
final class Preview {
    private final Activity host;
    private final Dialog dialog;
    private final ExecutorService worker;
    private final File file;
    private final Consumer<Boolean> done;
    private ImageView image;
    private VideoView media;
    private PdfRenderer pdf;
    private Button previous,next;
    private TextView counter;
    private int page;
    private boolean failed;
    private volatile boolean closed;

    Preview(Activity host,ExecutorService worker,File file,Consumer<Boolean> done){
        this.host=host;this.worker=worker;this.file=file;this.done=done;
        dialog=new Dialog(host,android.R.style.Theme_Material_Light_NoActionBar);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
    void show(JSONObject options) throws Exception {
        String kind=options.getString("kind");
        LinearLayout layout=new LinearLayout(host);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad=(int)(host.getResources().getDisplayMetrics().density*20);
        layout.setPadding(pad,pad*2,pad,pad*2);
        LinearLayout bar=new LinearLayout(host);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        TextView title=new TextView(host);
        title.setText(options.getString("name"));title.setMaxLines(2);title.setTextSize(17);
        bar.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        Button back=new Button(host);back.setText(options.getString("back"));
        back.setOnClickListener(v->dialog.dismiss());bar.addView(back);layout.addView(bar);
        FrameLayout center=new FrameLayout(host);
        layout.addView(center,new LinearLayout.LayoutParams(-1,0,1));
        dialog.setContentView(layout);
        dialog.setOnDismissListener(d->{
            closed=true;
            if(media!=null)media.stopPlayback();
            if(!worker.isShutdown())worker.execute(()->{if(pdf!=null)pdf.close();});
            done.accept(!failed);
        });
        if(kind.equals("image")||kind.equals("pdf")){
            image=new ImageView(host);
            image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            center.addView(image,new FrameLayout.LayoutParams(-1,-1));
            if(kind.equals("pdf")){
                LinearLayout nav=new LinearLayout(host);nav.setGravity(Gravity.CENTER);
                previous=new Button(host);previous.setText(options.getString("previous"));
                previous.setOnClickListener(v->render(page-1));
                next=new Button(host);next.setText(options.getString("next"));
                next.setOnClickListener(v->render(page+1));
                counter=new TextView(host);
                nav.addView(previous,new LinearLayout.LayoutParams(0,-2,1));
                nav.addView(counter);nav.addView(next,new LinearLayout.LayoutParams(0,-2,1));
                layout.addView(nav);
            }
            dialog.show();
            render(0);
        }else{
            media=new VideoView(host);
            center.addView(media,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
            MediaController controls=new MediaController(host);
            controls.setAnchorView(media);media.setMediaController(controls);
            media.setOnErrorListener((player,what,extra)->{fail();return true;});
            media.setOnPreparedListener(player->{if(!closed){media.start();controls.show(kind.equals("audio")?0:3000);}});
            media.setOnCompletionListener(player->{if(!closed)controls.show(0);});
            dialog.show();
            media.setVideoPath(file.getAbsolutePath());
        }
    }
    void dismiss(){if(dialog.isShowing())dialog.dismiss();}
    private void fail(){if(!closed){failed=true;dialog.dismiss();}}

    private void render(int index){
        if(previous!=null){previous.setEnabled(false);next.setEnabled(false);}
        worker.execute(()->{
            if(closed)return;
            try{
                Bitmap bitmap;
                if(previous==null){
                    BitmapFactory.Options opts=new BitmapFactory.Options();
                    opts.inJustDecodeBounds=true;
                    BitmapFactory.decodeFile(file.getPath(),opts);
                    opts.inJustDecodeBounds=false;
                    opts.inSampleSize=1;
                    while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>2048)opts.inSampleSize*=2;
                    bitmap=BitmapFactory.decodeFile(file.getPath(),opts);
                    if(bitmap==null)throw new IOException();
                }else{
                    if(pdf==null)pdf=new PdfRenderer(ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY));
                    try(PdfRenderer.Page src=pdf.openPage(index)){
                        float scale=2048f/Math.max(src.getWidth(),src.getHeight());
                        bitmap=Bitmap.createBitmap(Math.max(1,Math.round(src.getWidth()*scale)),
                            Math.max(1,Math.round(src.getHeight()*scale)),Bitmap.Config.ARGB_8888);
                        bitmap.eraseColor(Color.WHITE);
                        src.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    }
                }
                host.runOnUiThread(()->{
                    if(closed){bitmap.recycle();return;}
                    image.setImageBitmap(bitmap);
                    if(pdf!=null){
                        page=index;
                        counter.setText((index+1)+" / "+pdf.getPageCount());
                        previous.setEnabled(index>0);next.setEnabled(index+1<pdf.getPageCount());
                    }
                });
            }catch(Exception|OutOfMemoryError e){host.runOnUiThread(this::fail);}
        });
    }
}
