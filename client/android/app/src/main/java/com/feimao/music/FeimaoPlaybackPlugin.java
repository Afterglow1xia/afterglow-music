package com.feimao.music;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "FeimaoPlayback",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class FeimaoPlaybackPlugin extends Plugin {
    private static final String TAG = "AfterglowPlayback";
    private static FeimaoPlaybackPlugin instance;
    private PluginCall pending;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    public static FeimaoPlaybackPlugin current() {
        return instance;
    }

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void play(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            pending = call;
            requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
            return;
        }
        start(call);
    }

    @com.getcapacitor.annotation.PermissionCallback
    public void notificationsPermsCallback(PluginCall call) {
        start(pending != null ? pending : call);
        pending = null;
    }

    private void start(PluginCall call) {
        Intent intent = new Intent(getContext(), PlaybackService.class);
        if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(intent);
        else getContext().startService(intent);
        waitForService(call, 40);
    }

    private void waitForService(PluginCall call, int tries) {
        getActivity().runOnUiThread(() -> {
            PlaybackService service = PlaybackService.current();
            if (service == null) {
                if (tries <= 0) {
                    call.reject("播放服务还没准备好，请稍后重试");
                    return;
                }
                getActivity().getWindow().getDecorView().postDelayed(() -> waitForService(call, tries - 1), 50);
                return;
            }
            Double duration = call.getDouble("durationMs", 0d);
            String err = service.play(
                call.getString("url", ""),
                call.getString("title", ""),
                call.getString("artist", ""),
                call.getString("album", ""),
                call.getString("cover", ""),
                duration == null ? 0L : duration.longValue(),
                call.getString("playToken", "")
            );
            if (err != null) {
                call.reject(err);
                return;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service != null) service.pausePlayback();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service != null) service.stopPlayback();
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service == null) {
            call.reject("播放服务未启动");
            return;
        }
        if (!service.resumePlayback()) {
            call.reject("无法获取音频焦点，请暂停其他音频后重试");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void seek(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service != null) service.seekToSeconds(call.getDouble("seconds", 0d));
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service != null) service.setLevel(call.getFloat("volume", 1f));
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private File localAudioDir() {
        File dir = new File(getContext().getFilesDir(), "local_audio");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private String sanitizeId(String raw) {
        if (raw == null || raw.isEmpty()) return "track_" + System.currentTimeMillis();
        return raw.replaceAll("[^a-zA-Z0-9_-]", "_");
    }

    private String safeAudioExt(String fileName) {
        if (fileName == null) return ".audio";
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot >= fileName.length() - 1) return ".audio";
        String ext = fileName.substring(dot).toLowerCase(Locale.ROOT);
        if (ext.matches("^\\.(mp3|flac|m4a|ogg|wav|aac|opus|webm)$")) return ext;
        return ".audio";
    }

    @PluginMethod
    public void saveLocalAudio(PluginCall call) {
        String trackId = sanitizeId(call.getString("trackId", ""));
        String fileName = call.getString("fileName", "audio.mp3");
        String base64 = call.getString("base64", "");
        boolean append = Boolean.TRUE.equals(call.getBoolean("append", false));
        if (base64 == null || base64.isEmpty()) {
            call.reject("音频数据为空");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                File dir = localAudioDir();
                File target = new File(dir, trackId + safeAudioExt(fileName));
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(target, append)) {
                    fos.write(bytes);
                    fos.flush();
                }
                JSObject result = new JSObject();
                result.put("uri", Uri.fromFile(target).toString());
                result.put("nativePath", target.getAbsolutePath());
                result.put("size", target.length());
                Log.i(TAG, "saveLocalAudio id=" + trackId + " append=" + append + " size=" + target.length());
                call.resolve(result);
            } catch (Exception e) {
                Log.e(TAG, "saveLocalAudio failed id=" + trackId, e);
                call.reject("保存本地音频到应用目录失败: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void checkLocalAudio(PluginCall call) {
        String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.trim().isEmpty()) {
            JSObject result = new JSObject();
            result.put("exists", false);
            result.put("size", 0);
            call.resolve(result);
            return;
        }
        ioExecutor.execute(() -> {
            boolean exists = false;
            long size = 0;
            try {
                Uri uri = Uri.parse(uriStr.trim());
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
                if ("file".equals(scheme)) {
                    String path = uri.getPath();
                    if (path != null) {
                        File f = new File(path);
                        exists = f.exists() && f.canRead() && f.length() > 0;
                        size = exists ? f.length() : 0;
                    }
                } else if ("content".equals(scheme)) {
                    try (AssetFileDescriptor afd = getContext().getContentResolver().openAssetFileDescriptor(uri, "r")) {
                        if (afd != null) {
                            exists = true;
                            size = Math.max(1, afd.getLength());
                        }
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "checkLocalAudio failed: " + e.getMessage());
                exists = false;
                size = 0;
            }
            JSObject result = new JSObject();
            result.put("exists", exists);
            result.put("size", size);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void deleteLocalAudio(PluginCall call) {
        String uriStr = call.getString("uri", "");
        ioExecutor.execute(() -> {
            try {
                if (uriStr != null && uriStr.startsWith("file://")) {
                    String path = Uri.parse(uriStr).getPath();
                    if (path != null) {
                        File target = new File(path);
                        File dir = localAudioDir();
                        if (target.getCanonicalPath().startsWith(dir.getCanonicalPath()) && target.exists()) {
                            target.delete();
                        }
                    }
                }
            } catch (Exception ignored) { }
            call.resolve();
        });
    }

    public void emitPlaying(String playToken, double seconds, double duration) {
        JSObject data = new JSObject();
        data.put("playToken", playToken);
        data.put("seconds", seconds);
        data.put("duration", duration);
        notifyListeners("playing", data);
    }

    public void emitTime(String playToken, double seconds, double duration) {
        JSObject data = new JSObject();
        data.put("playToken", playToken);
        data.put("seconds", seconds);
        data.put("duration", duration);
        notifyListeners("time", data);
    }

    public void emitEnded(String playToken) {
        JSObject data = new JSObject();
        data.put("playToken", playToken);
        notifyListeners("ended", data);
    }

    public void emitPaused(String playToken, boolean resume) {
        JSObject data = new JSObject();
        data.put("playToken", playToken);
        data.put("resume", resume);
        notifyListeners("paused", data);
    }

    public void emitError(String playToken, String code, String message, String detail) {
        JSObject data = new JSObject();
        data.put("playToken", playToken);
        data.put("code", code);
        data.put("message", message);
        data.put("detail", detail);
        notifyListeners("error", data);
    }

    public void emitSkip(String direction) {
        JSObject data = new JSObject();
        data.put("direction", direction);
        notifyListeners("skip", data);
    }
}
