package com.lovelyboy.apexfightpro;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.PowerManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private SeekBar gainSeekBar;
    private TextView gainLabel;
    private Button btnBoostToggle;
    private PowerManager.WakeLock wakeLock;
    private boolean isBoostOn = true;
    private float currentGain = 2.0f;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ApexVoicePro::MicLock");
            wakeLock.acquire(60 * 60 * 1000L);
        }

        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am != null) {
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            am.setSpeakerphoneOn(true);
        }

        webView = findViewById(R.id.webView);
        gainSeekBar = findViewById(R.id.gainSeekBar);
        gainLabel = findViewById(R.id.gainLabel);
        btnBoostToggle = findViewById(R.id.btnBoostToggle);

        checkPermissions();
        setupControls();
    }

    private void checkPermissions() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, 101);
        } else {
            initWebView();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 101 && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            initWebView();
        } else {
            Toast.makeText(this, "Mic Permission Required!", Toast.LENGTH_LONG).show();
        }
    }
      private void setupControls() {
        gainSeekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                int val = Math.max(progress, 50);
                currentGain = val / 50.0f;
                gainLabel.setText("APEX MIC BOOST: " + val + "%");
                injectGainUpdate();
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        });

        btnBoostToggle.setOnClickListener(v -> {
            isBoostOn = !isBoostOn;
            if (isBoostOn) {
                btnBoostToggle.setText("BOOST: ON");
                btnBoostToggle.setBackgroundColor(0xFF00A884);
            } else {
                btnBoostToggle.setText("BOOST: OFF");
                btnBoostToggle.setBackgroundColor(0xFFD32F2F);
            }
            injectGainUpdate();
        });
    }

    private void injectGainUpdate() {
        float activeGain = isBoostOn ? currentGain : 1.0f;
        String js = "if(window.apexGainNode){window.apexGainNode.gain.value=" + activeGain + ";}";
        if (webView != null) {
            webView.evaluateJavascript(js, null);
        }
    }

    private void initWebView() {
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setUserAgentString("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                injectApexAudioEngine();
            }
        });

        webView.loadUrl("https://web.whatsapp.com");
    }

    private void injectApexAudioEngine() {
        String script = "(function(){" +
            "if(window.apexEngineLoaded) return;" +
            "window.apexEngineLoaded = true;" +
            "const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);" +
            "navigator.mediaDevices.getUserMedia = async function(constraints){" +
            "  if(constraints && constraints.audio){" +
            "    constraints.audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };" +
            "  }" +
            "  const stream = await origGetUserMedia(constraints);" +
            "  if(stream.getAudioTracks().length > 0){" +
            "    const ctx = new (window.AudioContext || window.webkitAudioContext)();" +
            "    const src = ctx.createMediaStreamSource(stream);" +
            "    const comp = ctx.createDynamicsCompressor();" +
            "    comp.threshold.value = -12;" +
            "    comp.knee.value = 10;" +
            "    comp.ratio.value = 12;" +
            "    comp.attack.value = 0.002;" +
            "    comp.release.value = 0.15;" +
            "    const gain = ctx.createGain();" +
            "    gain.gain.value = " + (isBoostOn ? currentGain : 1.0f) + ";" +
            "    window.apexGainNode = gain;" +
            "    src.connect(comp);" +
            "    comp.connect(gain);" +
            "    const dest = ctx.createMediaStreamDestination();" +
            "    gain.connect(dest);" +
            "    const outStream = new MediaStream();" +
            "    dest.stream.getAudioTracks().forEach(t => outStream.addTrack(t));" +
            "    stream.getVideoTracks().forEach(t => outStream.addTrack(t));" +
            "    return outStream;" +
            "  }" +
            "  return stream;" +
            "};" +
        "})();";
        webView.evaluateJavascript(script, null);
    }

    @Override
    protected void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        super.onDestroy();
    }
                                   }
