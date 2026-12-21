package com.nauta.cuentas;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;

public class MainActivity extends Activity {
    private WebView web;

    private String fix(String a) {
        return a.startsWith("http") ? a : "http://" + a;
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final SharedPreferences sp = getSharedPreferences("cfg", MODE_PRIVATE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar = new LinearLayout(this);

        final EditText addr = new EditText(this);
        addr.setSingleLine(true);
        addr.setHint("192.168.1.5:3000");
        addr.setText(sp.getString("addr", "127.0.0.1:3000"));
        addr.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button go = new Button(this);
        go.setText("Conectar");
        bar.addView(addr);
        bar.addView(go);

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        root.addView(bar);
        root.addView(web);
        setContentView(root);

        go.setOnClickListener(v -> {
            String a = addr.getText().toString().trim();
            if (a.isEmpty()) return;
            sp.edit().putString("addr", a).apply();
            web.loadUrl(fix(a));
        });
        web.loadUrl(fix(addr.getText().toString().trim()));
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
