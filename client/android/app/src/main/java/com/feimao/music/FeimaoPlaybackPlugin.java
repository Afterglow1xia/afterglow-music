package com.feimao.music;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

@CapacitorPlugin(
    name = "FeimaoPlayback",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class FeimaoPlaybackPlugin extends Plugin {
    private static FeimaoPlaybackPlugin instance;
    private PluginCall pending;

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
        String url = call.getString("url", "");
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
                    call.reject("播放服务还没准备好");
                    return;
                }
                getActivity().getWindow().getDecorView().postDelayed(() -> waitForService(call, tries - 1), 50);
                return;
            }
            Double duration = call.getDouble("durationMs", 0d);
            service.play(
                call.getString("url", ""),
                call.getString("title", ""),
                call.getString("artist", ""),
                call.getString("album", ""),
                call.getString("cover", ""),
                duration == null ? 0L : duration.longValue()
            );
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
    public void resume(PluginCall call) {
        PlaybackService service = PlaybackService.current();
        if (service != null) service.resumePlayback();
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

    public void emitTime(double seconds, double duration) {
        JSObject data = new JSObject();
        data.put("seconds", seconds);
        data.put("duration", duration);
        notifyListeners("time", data);
    }

    public void emitEnded() {
        notifyListeners("ended", new JSObject());
    }

    public void emitPaused(boolean resume) {
        JSObject data = new JSObject();
        data.put("resume", resume);
        notifyListeners("paused", data);
    }

    public void emitSkip(String direction) {
        JSObject data = new JSObject();
        data.put("direction", direction);
        notifyListeners("skip", data);
    }
}
