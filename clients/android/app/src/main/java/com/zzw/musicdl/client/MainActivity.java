package com.zzw.musicdl.client;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.os.Environment;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final String PREFS = "musicdl";
    private static final String KEY_SERVER = "server_url";
    private static final String KEY_DOWNLOAD_DIR = "download_dir";
    private static final String DEFAULT_SERVER_URL = "http://139.196.167.38:8765/";
    private static final String DEFAULT_DOWNLOAD_DIR = "MusicDL";
    private static final int BG = Color.rgb(20, 18, 30);
    private static final int PANEL = Color.rgb(30, 26, 43);
    private static final int TEXT = Color.rgb(244, 238, 248);
    private static final int MUTED = Color.rgb(165, 156, 173);
    private static final int ACCENT = Color.rgb(255, 107, 157);

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progress;
    private LinearLayout bottomNav;
    private SharedPreferences prefs;
    private boolean bundledUiInjected;
    private final ConcurrentHashMap<Long, String> downloadTaskMap = new ConcurrentHashMap<>();
    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
            String meta = downloadTaskMap.remove(id);
            if (meta == null || webView == null) return;
            String downloadState = "failed";
            DownloadManager manager =
                    (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            try (Cursor cursor = manager.query(
                    new DownloadManager.Query().setFilterById(id))) {
                if (cursor != null && cursor.moveToFirst()) {
                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(
                            DownloadManager.COLUMN_STATUS));
                    if (status == DownloadManager.STATUS_SUCCESSFUL) downloadState = "completed";
                }
            }
            String[] parts = meta.split("\\|", 2);
            String js = "window.dispatchEvent(new CustomEvent('musicdl-native-download',{detail:{taskId:" +
                    JSONObject.quote(parts[0]) + ",trackIndex:" +
                    (parts.length > 1 ? parts[1] : "0") + ",state:" +
                    JSONObject.quote(downloadState) + "}}));";
            webView.evaluateJavascript(js, null);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(downloadReceiver, filter);
        }
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        root.setFitsSystemWindows(true);
        setContentView(root);

        String serverUrl = prefs.getString(KEY_SERVER, DEFAULT_SERVER_URL);
        if (serverUrl.isEmpty()) {
            showSetup("");
        } else {
            showWebView(serverUrl);
        }
    }

    private void showSetup(String currentUrl) {
        CookieManager.getInstance().setAcceptCookie(true);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);
        panel.setPadding(dp(28), dp(36), dp(28), dp(28));

        TextView mark = new TextView(this);
        mark.setText("♪");
        mark.setTextColor(Color.rgb(33, 21, 37));
        mark.setTextSize(32);
        mark.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        mark.setGravity(Gravity.CENTER);
        mark.setBackgroundColor(ACCENT);
        panel.addView(mark, new LinearLayout.LayoutParams(dp(64), dp(64)));

        TextView eyebrow = new TextView(this);
        eyebrow.setText("MUSICDL ANDROID");
        eyebrow.setTextColor(Color.rgb(255, 180, 107));
        eyebrow.setTextSize(11);
        eyebrow.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        eyebrow.setLetterSpacing(0.14f);
        LinearLayout.LayoutParams eyebrowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        eyebrowLp.topMargin = dp(24);
        panel.addView(eyebrow, eyebrowLp);

        TextView title = new TextView(this);
        title.setText("连接你的音乐服务");
        title.setTextColor(TEXT);
        title.setTextSize(29);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        panel.addView(title);

        TextView help = new TextView(this);
        help.setText("连接到你的 MusicDL 服务。进入页面后可使用账号注册或登录；下载目录为系统 Downloads 下的自定义子文件夹。");
        help.setTextColor(MUTED);
        help.setTextSize(14);
        help.setLineSpacing(0, 1.45f);
        LinearLayout.LayoutParams helpLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        helpLp.topMargin = dp(12);
        helpLp.bottomMargin = dp(24);
        panel.addView(help, helpLp);

        EditText urlInput = field("服务器地址", "https://music.example.com");
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        panel.addView(urlInput);

        TextView downloadLabel = label("下载子目录");
        LinearLayout.LayoutParams downloadLabelLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        downloadLabelLp.topMargin = dp(16);
        panel.addView(downloadLabel, downloadLabelLp);

        EditText downloadInput = new EditText(this);
        downloadInput.setHint(DEFAULT_DOWNLOAD_DIR);
        downloadInput.setSingleLine(true);
        downloadInput.setTextColor(TEXT);
        downloadInput.setHintTextColor(MUTED);
        downloadInput.setTextSize(14);
        downloadInput.setPadding(dp(14), 0, dp(14), 0);
        downloadInput.setBackgroundColor(PANEL);
        downloadInput.setText(prefs.getString(KEY_DOWNLOAD_DIR, DEFAULT_DOWNLOAD_DIR));
        panel.addView(downloadInput, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));

        TextView error = new TextView(this);
        error.setTextColor(Color.rgb(255, 138, 152));
        error.setTextSize(12);
        LinearLayout.LayoutParams errorLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        errorLp.topMargin = dp(8);
        panel.addView(error, errorLp);

        Button connect = new Button(this);
        connect.setText("连接");
        connect.setTextSize(15);
        connect.setTextColor(Color.rgb(33, 21, 37));
        connect.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        connect.setBackgroundColor(ACCENT);
        LinearLayout.LayoutParams buttonLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        buttonLp.topMargin = dp(8);
        panel.addView(connect, buttonLp);

        connect.setOnClickListener((v) -> {
            String normalized = normalizeUrl(urlInput.getText().toString());
            if (normalized == null) {
                error.setText("请输入有效的 HTTP 或 HTTPS 地址");
                return;
            }
            error.setText("");
            prefs.edit().putString(KEY_SERVER, normalized).apply();
            prefs.edit().putString(KEY_DOWNLOAD_DIR,
                    normalizeDownloadDir(downloadInput.getText().toString())).apply();
            showWebView(normalized);
        });

        root.removeAllViews();
        root.addView(panel, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        urlInput.setText(currentUrl);
        urlInput.requestFocus();
    }

    private EditText field(String hint, String placeholder) {
        EditText input = new EditText(this);
        input.setHint(hint);
        input.setTextColor(TEXT);
        input.setHintTextColor(MUTED);
        input.setTextSize(14);
        input.setPadding(dp(14), 0, dp(14), 0);
        input.setBackgroundColor(PANEL);
        input.setContentDescription(placeholder);
        return input;
    }

    private TextView label(String value) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(MUTED);
        view.setTextSize(12);
        return view;
    }

    private String normalizeUrl(String rawUrl) {
        String value = rawUrl == null ? "" : rawUrl.trim();
        if (value.isEmpty()) return null;
        if (!value.matches("(?i)^https?://.*")) value = "https://" + value;
        Uri parsed = Uri.parse(value);
        if (parsed.getHost() == null) return null;
        return parsed.toString();
    }

    private String normalizeDownloadDir(String rawDir) {
        String value = rawDir == null ? "" : rawDir.trim();
        value = value.replace("\\", "_").replace("/", "_");
        value = value.replaceAll("[\\p{Cntrl}]", "").replaceAll("^[. ]+|[. ]+$", "");
        if (value.isEmpty()) value = DEFAULT_DOWNLOAD_DIR;
        return value.substring(0, Math.min(48, value.length()));
    }

    private void showWebView(String serverUrl) {
        root.removeAllViews();

        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(false);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " MusicDLAndroid/1.0");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(ACCENT));

        FrameLayout.LayoutParams webLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        root.addView(webView, webLp);

        bottomNav = new LinearLayout(this);
        bottomNav.setOrientation(LinearLayout.HORIZONTAL);
        bottomNav.setGravity(Gravity.CENTER_VERTICAL);
        bottomNav.setBackgroundColor(Color.rgb(12, 12, 16));
        bottomNav.setElevation(dp(12));
        bottomNav.setVisibility(View.GONE);
        addBottomButton(bottomNav, "⌂", "发现", "discover");
        addBottomButton(bottomNav, "♥", "喜欢", "favorites");
        addBottomButton(bottomNav, "↓", "任务", "downloads");
        addBottomButton(bottomNav, "⚙", "设置", "__settings");
        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(62), Gravity.BOTTOM);
        root.addView(bottomNav, bottomLp);

        FrameLayout.LayoutParams progressLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP);
        root.addView(progress, progressLp);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                bundledUiInjected = false;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                Uri server = Uri.parse(prefs.getString(KEY_SERVER, ""));
                if (server.getHost() != null && server.getHost().equalsIgnoreCase(target.getHost())) {
                    return false;
                }
                String scheme = target.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    startActivity(new Intent(Intent.ACTION_VIEW, target));
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this,
                            "无法连接服务器，长按页面可重新配置", Toast.LENGTH_LONG).show();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                injectBundledUi(view);
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                if (!url.startsWith("http://") && !url.startsWith("https://")) {
                    Toast.makeText(MainActivity.this,
                            "当前下载链接暂不受支持", Toast.LENGTH_SHORT).show();
                    return;
                }
                String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.setMimeType(mimeType);
                request.addRequestHeader("User-Agent", userAgent);
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) request.addRequestHeader("Cookie", cookie);
                request.setTitle(filename);
                request.setDescription("MusicDL 正在下载");
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String downloadDir = normalizeDownloadDir(
                        prefs.getString(KEY_DOWNLOAD_DIR, DEFAULT_DOWNLOAD_DIR));
                request.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS, downloadDir + "/" + filename);
                DownloadManager manager =
                        (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                manager.enqueue(request);
                Toast.makeText(MainActivity.this, "已加入下载队列", Toast.LENGTH_SHORT).show();
            }
        });

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void openDownloadSettings() {
                runOnUiThread(() -> showSetup(serverUrl.split("\\?", 2)[0]));
            }

            @JavascriptInterface
            public void setBottomNavVisible(boolean visible) {
                runOnUiThread(() -> {
                    bottomNav.setVisibility(visible ? View.VISIBLE : View.GONE);
                    FrameLayout.LayoutParams params =
                            (FrameLayout.LayoutParams) webView.getLayoutParams();
                    params.bottomMargin = visible ? dp(62) : 0;
                    webView.setLayoutParams(params);
                });
            }

            @JavascriptInterface
            public boolean saveUrl(String url, String filename, String taskId, int trackIndex) {
                if (url == null || !url.matches("(?i)^https?://.*")) return false;
                String safeName = filename == null ? "track.mp3" :
                        filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) request.addRequestHeader("Cookie", cookie);
                request.setTitle(safeName);
                request.setDescription("MusicDL 下载");
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String downloadDir = normalizeDownloadDir(
                        prefs.getString(KEY_DOWNLOAD_DIR, DEFAULT_DOWNLOAD_DIR));
                request.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS, downloadDir + "/" + safeName);
                DownloadManager manager =
                        (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                long id = manager.enqueue(request);
                downloadTaskMap.put(id, taskId + "|" + trackIndex);
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this, "已加入系统下载", Toast.LENGTH_SHORT).show());
                return true;
            }
        }, "MusicDLNative");

        webView.setOnLongClickListener((v) -> {
            Toast.makeText(this, "打开服务器设置", Toast.LENGTH_SHORT).show();
            showSetup(serverUrl.split("\\?", 2)[0]);
            return true;
        });

        webView.loadUrl(serverUrl);
    }

    private void addBottomButton(LinearLayout parent, String icon, String label, String section) {
        TextView button = new TextView(this);
        button.setText(icon + "\n" + label);
        button.setGravity(Gravity.CENTER);
        button.setTextColor(section.equals("discover") ? TEXT : MUTED);
        button.setTextSize(10);
        button.setLineSpacing(0, .9f);
        button.setBackgroundColor(Color.TRANSPARENT);
        button.setOnClickListener((v) -> {
            if ("__settings".equals(section)) {
                showSetup(prefs.getString(KEY_SERVER, DEFAULT_SERVER_URL).split("\\?", 2)[0]);
                return;
            }
            if (webView != null) {
                webView.evaluateJavascript(
                        "var e=document.getElementById(" + JSONObject.quote(section) + ");" +
                        "if(e)e.scrollIntoView({behavior:'smooth',block:'start'});",
                        null);
            }
        });
        parent.addView(button, new LinearLayout.LayoutParams(0, dp(62), 1f));
    }

    private void injectBundledUi(WebView view) {
        if (bundledUiInjected) return;
        bundledUiInjected = true;
        try {
            String html = readAsset("musicdl-ui/index.html");
            String css = readAsset("musicdl-ui/style.css");
            String js = readAsset("musicdl-ui/app.js");
            Matcher matcher = Pattern.compile("(?is)<body[^>]*>(.*?)</body>").matcher(html);
            String body = matcher.find() ? matcher.group(1) : "";
            body = body.replaceAll("(?is)<script[^>]*>.*?</script>", "");
            String script =
                    "(function(){" +
                    "document.querySelectorAll('link[rel=stylesheet],script[src]').forEach(function(n){n.remove();});" +
                    "document.documentElement.classList.add('mobile-client');" +
                    "var v=document.querySelector('meta[name=viewport]');" +
                    "if(!v){v=document.createElement('meta');v.name='viewport';document.head.appendChild(v);}" +
                    "v.content='width=device-width,initial-scale=1,viewport-fit=cover';" +
                    "document.body.innerHTML=" + JSONObject.quote(body) + ";" +
                    "var old=document.getElementById('musicdl-bundled-style');if(old){old.remove();}" +
                    "var s=document.createElement('style');s.id='musicdl-bundled-style';s.textContent=" +
                    JSONObject.quote(css) + ";document.head.appendChild(s);" +
                    "var a=document.createElement('script');a.textContent=" + JSONObject.quote(js) +
                    ";document.body.appendChild(a);" +
                    "})();";
            view.evaluateJavascript(script, null);
        } catch (IOException ignored) {
            bundledUiInjected = false;
        }
    }

    private String readAsset(String name) throws IOException {
        try (InputStream input = getAssets().open(name);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                output.write(buffer, 0, count);
            }
            return output.toString(StandardCharsets.UTF_8.name());
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(downloadReceiver); } catch (IllegalArgumentException ignored) {}
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
