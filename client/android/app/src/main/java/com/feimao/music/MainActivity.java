package com.feimao.music;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ImmersivePlugin.class);
        registerPlugin(FeimaoPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
