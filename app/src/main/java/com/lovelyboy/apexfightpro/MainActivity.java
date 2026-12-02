package com.apex.voicepro;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;

public class MainActivity extends AppCompatActivity {

    private WebView waWebView;
    private WebView panelWebView;
    private FrameLayout panelContainer;
    private ValueCallback<Uri[]> fileUploadCallback;
    private static final int FILE_CHOOSER_REQ = 1001;
    private static final int PERMISSION_REQ = 1002;
    private String engineJsCode = "";

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        checkPermissions();
        engineJsCode = loadAssetText("audio_engine.js");

        FrameLayout rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);

        // 1. WhatsApp Web View
        waWebView = new WebView(this);
        setupWebSettings(waWebView, true);
        waWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!engineJsCode.isEmpty()) {
                    waWebView.evaluateJavascript(engineJsCode, null);
                }
            }
        });
        waWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }
        });
        rootLayout.addView(waWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // 2. Floating Pro Button (👑 LOVELY BOY)
        TextView floatBtn = new TextView(this);
        floatBtn.setText("👑 LOVELY BOY");
        floatBtn.setTextColor(Color.WHITE);
        floatBtn.setTextSize(12f);
        floatBtn.setPadding(36, 22, 36, 22);
        GradientDrawable btnBg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{Color.parseColor("#FF1E7A"), Color.parseColor("#8E2DE2")}
        );
        btnBg.setCornerRadius(60f);
        btnBg.setStroke(3, Color.parseColor("#FFD700"));
        floatBtn.setBackground(btnBg);
        floatBtn.setElevation(16f);

        FrameLayout.LayoutParams btnParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnParams.gravity = Gravity.BOTTOM | Gravity.END;
        btnParams.setMargins(0, 0, 32, 180);
        rootLayout.addView(floatBtn, btnParams);

        // 3. Control Panel Overlay Container
        panelContainer = new FrameLayout(this);
        panelContainer.setBackgroundColor(Color.parseColor("#CC000000"));
        panelContainer.setVisibility(View.GONE);
        panelContainer.setElevation(24f);

        panelWebView = new WebView(this);
        setupWebSettings(panelWebView, false);
        panelWebView.addJavascriptInterface(new PanelBridge(), "AndroidBridge");
        panelWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                String[] mimeTypes = {"audio/*", "video/*"};
                intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
                startActivityForResult(Intent.createChooser(intent, "Select Audio or Video"), FILE_CHOOSER_REQ);
                return true;
            }
        });

        FrameLayout.LayoutParams panelParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );
        panelParams.setMargins(24, 90, 24, 60);
        panelContainer.addView(panelWebView, panelParams);
        rootLayout.addView(panelContainer);

        floatBtn.setOnClickListener(v -> {
            if (panelContainer.getVisibility() == View.VISIBLE) {
                panelContainer.setVisibility(View.GONE);
            } else {
                panelContainer.setVisibility(View.VISIBLE);
            }
        });

        setContentView(rootLayout);

        panelWebView.loadUrl("file:///android_asset/panel.html");
        waWebView.loadUrl("https://web.whatsapp.com/");
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void setupWebSettings(WebView wv, boolean desktopMode) {
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        if (desktopMode) {
            s.setUserAgentString("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36");
            s.setUseWideViewPort(true);
            s.setLoadWithOverviewMode(true);
            s.setSupportZoom(true);
            s.setBuiltInZoomControls(true);
            s.setDisplayZoomControls(false);
        }
    }

    private String loadAssetText(String fileName) {
        StringBuilder sb = new StringBuilder();
        try (InputStream is = getAssets().open(fileName);
             BufferedReader br = new BufferedReader(new InputStreamReader(is))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append("\n");
            }
        } catch (Exception ignored) {}
        return sb.toString();
    }

    private void checkPermissions() {
        String[] perms = {
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.MODIFY_AUDIO_SETTINGS,
                Manifest.permission.CAMERA
        };
        boolean need = false;
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                need = true;
            }
        }
        if (need) {
            ActivityCompat.requestPermissions(this, perms, PERMISSION_REQ);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ && fileUploadCallback != null) {
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            fileUploadCallback.onReceiveValue(results);
            fileUploadCallback = null;
        }
    }

    public class PanelBridge {
        @JavascriptInterface
        public void updateConfig(String jsonCfg) {
            runOnUiThread(() -> {
                String safeJson = jsonCfg.replace("'", "\\'");
                waWebView.evaluateJavascript("if(window.__UPDATE_APEX_CFG__) window.__UPDATE_APEX_CFG__('" + safeJson + "');", null);
            });
        }

        @JavascriptInterface
        public void closePanel() {
            runOnUiThread(() -> panelContainer.setVisibility(View.GONE));
        }

        @JavascriptInterface
        public void notifyMediaActive(boolean active) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Media/BG Audio Active!", Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void setMediaGain(float gain) {
            // Handled inside panel media player
        }
    }

    @Override
    public void onBackPressed() {
        if (panelContainer.getVisibility() == View.VISIBLE) {
            panelContainer.setVisibility(View.GONE);
        } else if (waWebView.canGoBack()) {
            waWebView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
