package dev.photonic.excalibur;

import android.os.Bundle;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

import java.util.List;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugins(List.of(FolderOpenerPlugin.class, LocalNetworkPlugin.class));
        super.onCreate(savedInstanceState);

        EdgeToEdge.enable(this);
    }
}
