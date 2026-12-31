package com.feimao.music;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** 锁屏、通知栏、系统实况胶囊和蓝牙用的前台播放服务。 */
public class PlaybackService extends MediaSessionService {
    private static final String TAG = "AfterglowPlayback";
    private static PlaybackService instance;
    private ExoPlayer player;
    private MediaSession session;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean resumeAfterTransient = false;
    private float volume = 1f;
    private String lastTitle = "Afterglow";
    private String lastArtist = "";
    private String currentPlayToken = "";
    private long playRequestStartedAtMs = 0L;
    private boolean playingReportedForToken = false;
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
        player.setWakeMode(C.WAKE_MODE_LOCAL);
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
                if (isPlaying) {
                    if (!playingReportedForToken && !currentPlayToken.isEmpty()) {
                        playingReportedForToken = true;
                        long elapsed = playRequestStartedAtMs > 0 ? (SystemClock.elapsedRealtime() - playRequestStartedAtMs) : 0L;
                        double sec = player.getCurrentPosition() / 1000.0;
                        double dur = Math.max(0, player.getDuration()) / 1000.0;
                        Log.i(TAG, "playing token=" + currentPlayToken + " timeToPlayingMs=" + elapsed + " pos=" + sec + " dur=" + dur);
                        FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
                        if (plugin != null) plugin.emitPlaying(currentPlayToken, sec, dur);
                    }
                } else {
                    handler.postDelayed(leaveForeground, 10 * 60 * 1000L);
                }
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (!playWhenReady && !currentPlayToken.isEmpty()) {
                    FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
                    if (plugin != null) plugin.emitPaused(currentPlayToken, resumeAfterTransient);
                }
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_ENDED && !currentPlayToken.isEmpty()) {
                    Log.i(TAG, "ended token=" + currentPlayToken);
                    FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
                    if (plugin != null) plugin.emitEnded(currentPlayToken);
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                String token = currentPlayToken;
                String code = error.getErrorCodeName();
                String detail = error.getMessage() != null ? error.getMessage() : "";
                Log.e(TAG, "playerError token=" + token + " code=" + code + " detail=" + detail, error);
                String friendly = friendlyErrorMessage(error);
                resumeAfterTransient = false;
                currentPlayToken = "";
                playingReportedForToken = false;
                if (player != null) {
                    player.stop();
                    player.clearMediaItems();
                }
                abandonFocus();
                stopForeground(STOP_FOREGROUND_REMOVE);
                FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
                if (plugin != null && !token.isEmpty()) {
                    plugin.emitError(token, code, friendly, detail);
                }
            }
        });
        ForwardingPlayer sessionPlayer = new ForwardingPlayer(player) {
            @Override
            public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon()
                    .add(COMMAND_SEEK_TO_NEXT)
                    .add(COMMAND_SEEK_TO_PREVIOUS)
                    .add(COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build();
            }

            @Override
            public boolean hasNextMediaItem() {
                return true;
            }

            @Override
            public boolean hasPreviousMediaItem() {
                return true;
            }

            @Override
            public void seekToNext() {
                emitSkip("next");
            }

            @Override
            public void seekToNextMediaItem() {
                emitSkip("next");
            }

            @Override
            public void seekToPrevious() {
                emitSkip("prev");
            }

            @Override
            public void seekToPreviousMediaItem() {
                emitSkip("prev");
            }
        };
        session = new MediaSession.Builder(this, sessionPlayer).setId("feimao").build();
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, filter);
        handler.postDelayed(this::emitTime, 500);
    }

    private String friendlyErrorMessage(PlaybackException error) {
        int code = error.errorCode;
        if (code == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND || code == PlaybackException.ERROR_CODE_IO_NO_PERMISSION) {
            return "本地音频文件不存在或权限已失效，请在本地音乐中点击「重新关联」";
        }
        if (code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED
            || code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED
            || code == PlaybackException.ERROR_CODE_DECODING_FAILED
            || code == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED) {
            return "音频文件损坏或格式不受支持，请尝试重新导入其他音频文件";
        }
        if (code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
            || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT) {
            return "网络连接失败，无法加载音频，请检查网络后重试";
        }
        return "原生播放器加载失败（" + error.getErrorCodeName() + "），请重试或重新关联文件";
    }

    private void emitSkip(String direction) {
        FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
        if (plugin != null) plugin.emitSkip(direction);
    }

    private void emitTime() {
        if (player != null && player.isPlaying() && !currentPlayToken.isEmpty()) {
            double sec = player.getCurrentPosition() / 1000.0;
            double dur = Math.max(0, player.getDuration()) / 1000.0;
            FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
            if (plugin != null) plugin.emitTime(currentPlayToken, sec, dur);
        }
        handler.postDelayed(this::emitTime, 500);
    }

    /**
     * 开始原生播放。返回 null 表示已提交给 ExoPlayer 准备播放；返回非空字符串表示同步拒绝原因。
     */
    public String play(String url, String title, String artist, String album, String cover, long durationMs, String playToken) {
        if (url == null || url.trim().isEmpty()) {
            return "播放地址为空，请重新选择或关联本地文件";
        }
        Uri uri = Uri.parse(url.trim());
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        if (!("file".equals(scheme) || "content".equals(scheme) || "http".equals(scheme) || "https".equals(scheme))) {
            Log.e(TAG, "rejected unsupported uri scheme=" + scheme + " token=" + playToken);
            return "原生播放器不支持此地址协议（" + (scheme.isEmpty() ? "unknown" : scheme) + "），请重新关联本地文件";
        }
        if ("file".equals(scheme)) {
            String path = uri.getPath();
            File f = path != null ? new File(path) : null;
            if (f == null || !f.exists() || !f.canRead() || f.length() <= 0) {
                Log.e(TAG, "file missing or unreadable token=" + playToken);
                return "本地音频文件不存在或无法读取，请在本地音乐中点击「重新关联」";
            }
        }
        if (!requestFocus()) {
            Log.w(TAG, "audio focus denied token=" + playToken);
            return "无法获取音频焦点（可能有其他应用正在播放或通话），请暂停其他音频后重试";
        }
        currentPlayToken = playToken == null ? "" : playToken;
        playingReportedForToken = false;
        playRequestStartedAtMs = SystemClock.elapsedRealtime();
        Log.i(TAG, "play start token=" + currentPlayToken + " uriScheme=" + scheme + " durationMs=" + durationMs);

        lastTitle = title == null || title.isEmpty() ? "Afterglow" : title;
        lastArtist = artist == null ? "" : artist;
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .setTitle(lastTitle)
            .setArtist(lastArtist)
            .setAlbumTitle(album)
            .setIsPlayable(true);
        if (durationMs > 0) meta.setDurationMs(durationMs);
        if (cover != null && !cover.isEmpty()) meta.setArtworkUri(Uri.parse(cover));
        MediaItem item = new MediaItem.Builder().setUri(uri).setMediaMetadata(meta.build()).build();
        player.setMediaItem(item);
        player.prepare();
        player.play();
        startForeground(1, buildMediaNotification(lastTitle, lastArtist));
        if (cover != null && cover.startsWith("http")) loadArtwork(cover, url, album, durationMs);
        return null;
    }

    private void loadArtwork(String cover, String mediaUrl, String album, long durationMs) {
        new Thread(() -> {
            Bitmap bitmap = downloadBitmap(cover);
            if (bitmap == null) return;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 86, out);
            byte[] bytes = out.toByteArray();
            handler.post(() -> {
                if (player == null || player.getCurrentMediaItem() == null) return;
                MediaMetadata.Builder meta = player.getMediaMetadata().buildUpon().setArtworkData(bytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
                if (durationMs > 0) meta.setDurationMs(durationMs);
                MediaItem current = player.getCurrentMediaItem();
                if (current == null || current.localConfiguration == null || !mediaUrl.equals(String.valueOf(current.localConfiguration.uri))) return;
                player.replaceMediaItem(player.getCurrentMediaItemIndex(), current.buildUpon().setMediaMetadata(meta.build()).build());
            });
        }, "feimao-cover").start();
    }

    private Bitmap downloadBitmap(String cover) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(cover).openConnection();
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(4000);
            try (InputStream stream = connection.getInputStream()) {
                return BitmapFactory.decodeStream(stream);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    public void pausePlayback() {
        resumeAfterTransient = false;
        if (player != null) player.pause();
    }

    public void stopPlayback() {
        Log.i(TAG, "stopPlayback prevToken=" + currentPlayToken);
        resumeAfterTransient = false;
        currentPlayToken = "";
        playingReportedForToken = false;
        if (player != null) {
            player.stop();
            player.clearMediaItems();
        }
        abandonFocus();
        stopForeground(STOP_FOREGROUND_REMOVE);
    }

    public boolean resumePlayback() {
        if (player == null) return false;
        if (!requestFocus()) {
            Log.w(TAG, "resume audio focus denied token=" + currentPlayToken);
            return false;
        }
        player.play();
        return true;
    }

    public void seekToSeconds(double seconds) {
        if (player != null) player.seekTo((long) (Math.max(0, seconds) * 1000));
    }

    public void setLevel(float next) {
        volume = next;
        if (player != null) player.setVolume(next);
    }

    private void pauseFromFocus(boolean resumeLater) {
        resumeAfterTransient = resumeLater;
        if (player != null) player.pause();
        FeimaoPlaybackPlugin plugin = FeimaoPlaybackPlugin.current();
        if (plugin != null && !currentPlayToken.isEmpty()) plugin.emitPaused(currentPlayToken, resumeLater);
    }

    private void abandonFocus() {
        if (focusRequest != null && audioManager != null && Build.VERSION.SDK_INT >= 26) {
            try {
                audioManager.abandonAudioFocusRequest(focusRequest);
            } catch (Exception ignored) { }
            focusRequest = null;
        }
    }

    private boolean requestFocus() {
        if (audioManager == null) return false;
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

    private Notification buildMediaNotification(String title, String artist) {
        if (Build.VERSION.SDK_INT >= 26) {
            android.app.NotificationChannel channel = new android.app.NotificationChannel("feimao-playback", "Afterglow 播放", android.app.NotificationManager.IMPORTANCE_LOW);
            android.app.NotificationManager manager = getSystemService(android.app.NotificationManager.class);
            manager.createNotificationChannel(channel);
        }
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, "feimao-playback")
            : new Notification.Builder(this);
        builder.setContentTitle(title)
            .setContentText(artist)
            .setSmallIcon(R.drawable.ic_stat_feimao)
            .setContentIntent(content)
            .setOngoing(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT);
        if (session != null) {
            builder.setStyle(new Notification.MediaStyle().setMediaSession(session.getPlatformToken()).setShowActionsInCompactView(0, 1, 2));
        }
        return builder.build();
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        abandonFocus();
        try { unregisterReceiver(noisy); } catch (IllegalArgumentException ignored) { }
        if (session != null) session.release();
        if (player != null) player.release();
        instance = null;
        super.onDestroy();
    }
}
