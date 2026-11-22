package io.voxarc.vaak;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;

public class RecordService extends Service {
    private static final String CHANNEL = "vaak-recording";
    private static MediaRecorder recorder;
    private static AudioRecord playback;
    private static Thread playbackThread;
    private static File output;
    private static volatile boolean playbackRunning;
    private static int pendingCode;
    private static Intent pendingData;
    private MediaProjection projection;

    static void startMic(Context context, WebView view) {
        webView = view;
        Intent intent = new Intent(context, RecordService.class);
        intent.setAction("mic");
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
        else context.startService(intent);
    }

    static void startPlayback(Context context, WebView view, int resultCode, Intent data) {
        webView = view;
        // Keep the original consent Intent. Re-parceling it through startService drops the audio grant.
        pendingCode = resultCode;
        pendingData = data;
        Intent intent = new Intent(context, RecordService.class);
        intent.setAction("playback");
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
        else context.startService(intent);
    }

    static void stop(Context context, WebView webView) {
        Intent intent = new Intent(context, RecordService.class);
        intent.setAction("stop");
        context.startService(intent);
        RecordService.webView = webView;
    }

    private static WebView webView;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_STICKY;
        String action = intent.getAction() == null ? "" : intent.getAction();
        if ("stop".equals(action)) {
            finish();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            becomeForeground("playback".equals(action));
            if ("playback".equals(action) && Build.VERSION.SDK_INT >= 29) {
                int code = pendingCode;
                Intent data = pendingData;
                pendingData = null;
                startPlaybackCapture(code, data);
            } else {
                startMicrophone();
            }
        } catch (Exception error) {
            Log.e("Vaak", "recording failed", error);
            String message = "playback".equals(action)
                ? "Call audio did not start. Allow screen capture when Android asks, then try again."
                : "Recording could not start. Allow the microphone and notifications, then try again.";
            NativeBridge.deliver(webView, null, message);
            try {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } catch (Exception ignored) {
                // startForeground may not have run.
            }
            stopSelf();
        }
        return START_STICKY;
    }

    private void becomeForeground(boolean playback) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Vaak recording", NotificationManager.IMPORTANCE_LOW));
        }
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this);
        Notification notification = builder
            .setContentTitle("Vaak is recording")
            .setContentText(playback ? "Capturing call audio" : "Capturing the microphone")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .build();
        if (Build.VERSION.SDK_INT >= 29) {
            int type = playback
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                : ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            startForeground(7, notification, type);
        } else {
            startForeground(7, notification);
        }
    }

    private void startMicrophone() throws Exception {
        stopMachines();
        output = new File(getCacheDir(), "vaak-native.m4a");
        if (output.exists() && !output.delete()) output = new File(getCacheDir(), "vaak-native-" + System.currentTimeMillis() + ".m4a");
        MediaRecorder next = new MediaRecorder();
        recorder = next;
        try {
            next.setAudioSource(MediaRecorder.AudioSource.MIC);
            next.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            next.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            next.setOutputFile(output.getAbsolutePath());
            next.prepare();
            next.start();
        } catch (Exception error) {
            try {
                next.release();
            } catch (Exception ignored) {
                // prepare failed before a usable recorder existed.
            }
            if (recorder == next) recorder = null;
            throw error;
        }
    }

    private void startPlaybackCapture(int resultCode, Intent data) {
        if (Build.VERSION.SDK_INT < 29 || data == null) {
            throw new IllegalStateException("Call audio needs a screen-capture result.");
        }
        stopMachines();
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(resultCode, data);
        if (projection == null) throw new IllegalStateException("The system did not share call audio.");
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                playbackRunning = false;
            }
        }, new Handler(Looper.getMainLooper()));
        // Playback capture only accepts media, game, and unknown usages. Voice-call audio is blocked by Android.
        AudioPlaybackCaptureConfiguration config = new AudioPlaybackCaptureConfiguration.Builder(projection)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
            .addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
            .build();
        int rate = 16000;
        int min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        playback = new AudioRecord.Builder()
            .setAudioPlaybackCaptureConfig(config)
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(rate)
                .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                .build())
            .setBufferSizeInBytes(Math.max(min, rate))
            .build();
        ByteArrayOutputStream pcm = new ByteArrayOutputStream();
        playbackRunning = true;
        playback.startRecording();
        playbackThread = new Thread(() -> {
            byte[] buffer = new byte[min];
            while (playbackRunning && playback != null) {
                int read = playback.read(buffer, 0, buffer.length);
                if (read > 0) pcm.write(buffer, 0, read);
            }
            output = new File(getCacheDir(), "vaak-playback.wav");
            try (java.io.FileOutputStream stream = new java.io.FileOutputStream(output)) {
                stream.write(wav(pcm.toByteArray(), rate));
            } catch (Exception ignored) {
                output = null;
            }
        });
        playbackThread.start();
    }

    private void finish() {
        playbackRunning = false;
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
                // An empty recorder throws. The file may still be missing.
            }
            recorder.release();
            recorder = null;
        }
        if (playback != null) {
            try {
                playback.stop();
            } catch (Exception ignored) {
                // Already stopped.
            }
            playback.release();
            playback = null;
        }
        if (playbackThread != null) {
            try {
                playbackThread.join(1500);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            playbackThread = null;
        }
        if (projection != null) {
            try {
                projection.stop();
            } catch (Exception ignored) {
                // The system may already have stopped the capture.
            }
            projection = null;
        }
        byte[] bytes = null;
        if (output != null && output.exists()) {
            try (FileInputStream input = new FileInputStream(output)) {
                java.io.ByteArrayOutputStream collected = new java.io.ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int n;
                while ((n = input.read(chunk)) > 0) collected.write(chunk, 0, n);
                bytes = collected.toByteArray();
            } catch (Exception ignored) {
                bytes = null;
            }
        }
        NativeBridge.deliver(webView, bytes, bytes == null ? "No audio was captured." : "Android recording");
    }

    private void stopMachines() {
        playbackRunning = false;
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
                // Nothing was captured yet.
            }
            recorder.release();
            recorder = null;
        }
    }

    private static byte[] wav(byte[] pcm, int rate) {
        int data = pcm.length;
        byte[] header = new byte[44 + data];
        header[0] = 'R'; header[1] = 'I'; header[2] = 'F'; header[3] = 'F';
        writeInt(header, 4, 36 + data);
        header[8] = 'W'; header[9] = 'A'; header[10] = 'V'; header[11] = 'E';
        header[12] = 'f'; header[13] = 'm'; header[14] = 't'; header[15] = ' ';
        writeInt(header, 16, 16);
        header[20] = 1; header[22] = 1;
        writeInt(header, 24, rate);
        writeInt(header, 28, rate * 2);
        header[32] = 2; header[34] = 16;
        header[36] = 'd'; header[37] = 'a'; header[38] = 't'; header[39] = 'a';
        writeInt(header, 40, data);
        System.arraycopy(pcm, 0, header, 44, data);
        return header;
    }

    private static void writeInt(byte[] buffer, int offset, int value) {
        buffer[offset] = (byte) (value & 0xff);
        buffer[offset + 1] = (byte) ((value >> 8) & 0xff);
        buffer[offset + 2] = (byte) ((value >> 16) & 0xff);
        buffer[offset + 3] = (byte) ((value >> 24) & 0xff);
    }
}
