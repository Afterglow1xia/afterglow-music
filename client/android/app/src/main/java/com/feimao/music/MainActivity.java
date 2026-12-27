package com.feimao.music;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ImmersivePlugin.class);
        registerPlugin(FeimaoPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewAlive();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewAlive();
    }

    /** 锁屏或切到后台时，不让 WebView 把播放状态和进度同步停掉。真正出声走前台播放服务。 */
    private void keepWebViewAlive() {
        if (this.bridge == null) return;
        WebView view = this.bridge.getWebView();
        if (view == null) return;
        view.onResume();
        view.resumeTimers();
    }
}
