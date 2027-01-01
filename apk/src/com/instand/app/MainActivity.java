package com.instand.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.view.Menu;
import android.view.MenuItem;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

public class MainActivity extends Activity {
    static final String PREF_URL = "backend_url";
    static final String DEFAULT_URL = "http://192.168.0.102:8080";
    WebView web;
    SharedPreferences prefs;
    EditText urlInput;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("instand", MODE_PRIVATE);
        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        web.setWebViewClient(new NavClient());
        web.loadUrl(currentUrl() + "/index.html");
    }

    String currentUrl() {
        return prefs.getString(PREF_URL, DEFAULT_URL);
    }

    void saveUrl(String v) {
        while (v.endsWith("/") && v.length() > 1) v = v.substring(0, v.length() - 1);
        if (v.isEmpty()) v = DEFAULT_URL;
        prefs.edit().putString(PREF_URL, v).apply();
    }

    void openSettings() {
        urlInput = new EditText(this);
        urlInput.setText(currentUrl());
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.addView(urlInput);

        new AlertDialog.Builder(this)
                .setTitle("设置后端地址")
                .setMessage("填入 Instand 服务地址（局域网或公网）")
                .setView(box)
                .setPositiveButton("保存", new SaveClick(this))
                .setNegativeButton("取消", null)
                .show();
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, 1, 0, "设置后端地址");
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == 1) { openSettings(); return true; }
        return super.onOptionsItemSelected(item);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}

class SaveClick implements DialogInterface.OnClickListener {
    MainActivity act;
    SaveClick(MainActivity a) { act = a; }
    public void onClick(DialogInterface d, int which) {
        String v = act.urlInput.getText().toString().trim();
        act.saveUrl(v);
        Toast.makeText(act, "已保存", Toast.LENGTH_SHORT).show();
        act.web.loadUrl(act.currentUrl() + "/index.html");
    }
}

class NavClient extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
            view.loadUrl(url);
        }
        return true;
    }
}
