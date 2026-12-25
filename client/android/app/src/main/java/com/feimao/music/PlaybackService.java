package com.feimao.music;

import android.app.Notification;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/** 锁屏、通知栏和蓝牙用的前台播放服务。 */
public class PlaybackService extends MediaSessionService {
    private static PlaybackService instance;
    private ExoPlayer player;
    private MediaSession session;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean resumeAfterTransient = false;
    private float volume = 1f;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable leaveForeground = () -> {
        if (player != null && !player.isPlaying()) stopForeground(STOP_FOREGROUND_REMOVE);
    };
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) pauseFromFocus(false);
        }
    };

    public static PlaybackService current() {
        return instance;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        DefaultMediaNotificationProvider provider = new DefaultMediaNotificationProvider(this);
        provider.setSmallIcon(R.drawable.ic_stat_feimao);
        setMediaNotificationProvider(provider);
        instance = this;
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(
            new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            false
        );
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                handler.removeCallbacks(leaveForeground);
                if (!isPlaying) handler.postDelayed(leaveForeground, 10 * 60 * 1000L);
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_ENDED) {
                    FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
                    if (plugin != null) plugin.emitEnded();
                }
            }
        });
        session = new MediaSession.Builder(this, player).setId("feimao").build();
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, filter);
        handler.postDelayed(this::emitTime, 500);
    }

    private void emitTime() {
        if (player != null && player.isPlaying()) {
            FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
            if (plugin != null) plugin.emitTime(player.getCurrentPosition() / 1000.0, player.getDuration() / 1000.0);
        }
        handler.postDelayed(this::emitTime, 500);
    }

    public void play(String url, String title, String artist, String album) {
        if (!requestFocus()) return;
        MediaMetadata metadata = new MediaMetadata.Builder().setTitle(title).setArtist(artist).setAlbumTitle(album).build();
        MediaItem item = new MediaItem.Builder().setUri(Uri.parse(url)).setMediaMetadata(metadata).build();
        player.setMediaItem(item);
        player.prepare();
        player.play();
        startForeground(1, buildFallbackNotification(title, artist));
    }

    public void pausePlayback() {
        resumeAfterTransient = false;
        if (player != null) player.pause();
    }

    public void resumePlayback() {
        if (requestFocus() && player != null) player.play();
    }

    public void seekToSeconds(double seconds) {
        if (player != null) player.seekTo((long) (seconds * 1000));
    }

    public void setLevel(float next) {
        volume = next;
        if (player != null) player.setVolume(next);
    }

    private void pauseFromFocus(boolean resumeLater) {
        resumeAfterTransient = resumeLater;
        if (player != null) player.pause();
        FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
        if (plugin != null) plugin.emitPaused(resumeLater);
    }

    private boolean requestFocus() {
        AudioManager.OnAudioFocusChangeListener listener = focus -> {
            if (focus == AudioManager.AUDIOFOCUS_LOSS) pauseFromFocus(false);
            else if (focus == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) pauseFromFocus(true);
            else if (focus == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) setLevel(0.2f);
            else if (focus == AudioManager.AUDIOFOCUS_GAIN) {
                setLevel(volume <= 0.2f ? 1f : volume);
                if (resumeAfterTransient) resumePlayback();
            }
        };
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(listener)
            .build();
        return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private Notification buildFallbackNotification(String title, String artist) {
        android.app.NotificationChannel channel;
        if (Build.VERSION.SDK_INT >= 26) {
            channel = new android.app.NotificationChannel("feimao-playback", "飞猫音乐", android.app.NotificationManager.IMPORTANCE_LOW);
            android.app.NotificationManager manager = getSystemService(android.app.NotificationManager.class);
            manager.createNotificationChannel(channel);
            return new Notification.Builder(this, "feimao-playback")
                .setContentTitle(title)
                .setContentText(artist)
                .setSmallIcon(R.drawable.ic_stat_feimao)
                .setOngoing(true)
                .build();
        }
        return new Notification.Builder(this)
            .setContentTitle(title)
            .setContentText(artist)
            .setSmallIcon(R.drawable.ic_stat_feimao)
            .build();
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        try { unregisterReceiver(noisy); } catch (IllegalArgumentException ignored) { }
        if (session != null) session.release();
        if (player != null) player.release();
        instance = null;
        super.onDestroy();
    }
}
