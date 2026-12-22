package uz.makhsudov.agents.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.io.ByteArrayInputStream
import kotlin.concurrent.thread

/**
 * Bitta Activity: ulanmagan bo'lsa «ulash kodi» ekrani, ulangan bo'lsa bulutdagi boshqaruv (Windows dasturi bilan
 * bir xil sahifa va ma'lumot) WebView ichida. Sahifa serverda turadi: Windows uchun chiqqan UI yangilanishi
 * telefonda ham darhol ko'rinadi, APK faqat qobiq (kirish, bildirishnoma, yangilash) uchun.
 */
class MainActivity : Activity() {
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private lateinit var pairView: View
    private lateinit var pairInput: EditText
    private lateinit var pairStatus: TextView
    private lateinit var pairButton: Button
    private lateinit var tgButton: Button
    private lateinit var tgInfo: TextView
    private lateinit var offlineView: View
    private lateinit var progress: ProgressBar
    private var pendingShare: String? = null
    private val bg = Color.parseColor("#07070A")
    private val accent = Color.parseColor("#8B6CFF")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this).apply { setBackgroundColor(bg) }
        setContentView(root)
        buildPairing()
        buildOffline()
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 11)
        SyncWorker.schedule(this)
        handleIntent(intent)
        if (Store.session(this).isBlank()) showPairing(auto = true) else showApp()
        autoCheckUpdate()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
        if (pendingShare != null && web != null) injectShare()
    }

    private fun handleIntent(i: Intent?) {
        i ?: return
        if (i.action == Intent.ACTION_SEND && i.type == "text/plain") {
            pendingShare = i.getStringExtra(Intent.EXTRA_TEXT)?.take(6000)
        } else if (i.action == Intent.ACTION_VIEW && i.data?.host == "pair") {
            val code = i.data?.getQueryParameter("code")
            if (!code.isNullOrBlank() && Store.session(this).isBlank()) {
                pairInput.setText(code)
                ui.post { redeem() }
            }
        }
    }

    // ------------------------------------------------------------------ ulash ekrani
    private fun buildPairing() {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(28), dp(64), dp(28), dp(28))
        }
        fun tv(text: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
            this.text = text; textSize = size; setTextColor(color); gravity = Gravity.CENTER
            if (bold) setTypeface(typeface, Typeface.BOLD)
        }
        col.addView(tv("Makhsudov AI Agent", 24f, Color.WHITE, true))
        col.addView(tv(
            "Telefonni Telegram hisobingizga ulang. Kompyuterdagi agent bilan bitta hisob, bitta ma'lumot: vazifalar ikki tomonda ham ko'rinadi.",
            14f, Color.parseColor("#A8A8B8"),
        ).apply { setPadding(0, dp(12), 0, dp(24)) })
        tgButton = Button(this).apply {
            text = "Telegram orqali kirish"; setTextColor(Color.WHITE); setBackgroundColor(accent)
            setOnClickListener {
                val p = Store.pending(this@MainActivity)
                if (p != null) openTelegram(p) else startTelegramLogin()
            }
        }
        col.addView(tgButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)))
        tgInfo = tv("", 14f, Color.parseColor("#C9C9D6")).apply { setPadding(0, dp(14), 0, 0) }
        col.addView(tgInfo)
        col.addView(tv("yoki ulash kodi bilan", 12f, Color.parseColor("#7A7A90")).apply { setPadding(0, dp(28), 0, dp(6)) })
        pairInput = EditText(this).apply {
            hint = "ABCDE-FGHJK"
            setHintTextColor(Color.parseColor("#55556A"))
            setTextColor(Color.WHITE)
            textSize = 22f; typeface = Typeface.MONOSPACE; gravity = Gravity.CENTER
            letterSpacing = 0.12f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            imeOptions = EditorInfo.IME_ACTION_DONE
            setOnEditorActionListener { _, _, _ -> redeem(); true }
        }
        col.addView(pairInput, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        pairButton = Button(this).apply {
            text = "Kod bilan ulash"; setTextColor(Color.WHITE); setBackgroundColor(Color.parseColor("#2A2A38"))
            setOnClickListener { redeem() }
        }
        col.addView(pairButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)).apply { topMargin = dp(12) })
        pairStatus = tv("", 13f, Color.parseColor("#FF8A8A")).apply { setPadding(0, dp(14), 0, 0) }
        col.addView(pairStatus)
        pairView = col
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        col.visibility = View.GONE
    }

    private fun showPairing(message: String = "", auto: Boolean = false) {
        web?.visibility = View.GONE
        offlineView.visibility = View.GONE
        pairStatus.text = message
        pairView.visibility = View.VISIBLE
        // Birinchi ochilishda foydalanuvchi o'zi hech narsa bosmasdan Telegramdagi botga o'tadi
        if (auto && message.isBlank() && Store.pending(this) == null) startTelegramLogin() else resumePending()
    }

    // ------------------------------------------------------------------ Telegram orqali avtomatik kirish
    /** Kirish so'rovi bulutda yaratiladi va Telegramda kirish boti ochiladi; tasdiqlanishi bilan ilova o'zi kiradi. */
    private fun startTelegramLogin() {
        tgButton.isEnabled = false
        pairStatus.setTextColor(Color.parseColor("#A8A8B8")); pairStatus.text = "Telegramga ulanmoqda…"
        thread {
            try {
                val r = Api.mobileStart()
                val p = listOf(r.getString("nonce"), r.optString("check"), r.optString("tgUrl"), r.optString("url"), r.optLong("expiresAt").toString())
                ui.post {
                    Store.setPending(this, p)
                    tgButton.isEnabled = true
                    pairStatus.text = ""
                    openTelegram(p)
                    resumePending()
                }
            } catch (e: Api.ApiException) {
                ui.post { tgButton.isEnabled = true; fail(if (e.status == 503) "Telegram orqali kirish hali yoqilmagan. Pastda ulash kodini kiriting." else e.message ?: "Xato") }
            } catch (e: Exception) {
                ui.post { tgButton.isEnabled = true; fail("Internetga ulanib bo'lmadi. Aloqani tekshiring.") }
            }
        }
    }

    private fun openTelegram(p: List<String>) {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(p[2]))) }
        catch (_: Exception) {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(p[3]))) }
            catch (_: Exception) { toast("Telegram topilmadi. Telegram ilovasini o'rnating.", long = true) }
        }
    }

    private var polling = false
    private val pollTick = object : Runnable { override fun run() { pollOnce() } }

    private fun resumePending() {
        val p = Store.pending(this)
        if (p == null || Store.session(this).isNotBlank()) { tgInfo.text = ""; return }
        tgInfo.text = "Telegramda ochilgan botda «Ha, bu menman» tugmasini bosing.\nTasdiqlash kodi: ${p[1]}"
        tgButton.text = "Telegramni qayta ochish"
        if (!polling) { polling = true; ui.postDelayed(pollTick, 1500) }
    }

    private fun pollOnce() {
        val p = Store.pending(this)
        if (p == null || Store.session(this).isNotBlank() || pairView.visibility != View.VISIBLE) { polling = false; return }
        thread {
            var next = true
            try {
                val r = Api.mobilePoll(p[0])
                if (r.optString("status") == "ok") {
                    val session = r.getString("session")
                    next = false
                    ui.post {
                        polling = false
                        Store.setPending(this, null)
                        Store.setSession(this, session)
                        tgInfo.text = ""; tgButton.text = "Telegram orqali kirish"
                        showApp(reload = true)
                    }
                }
            } catch (e: Api.ApiException) {
                if (e.status == 403 || e.status == 410 || e.status == 409) {
                    next = false
                    val msg = if (e.status == 403) "Kirish rad etildi." else "Kirish so'rovi eskirgan. Qayta urinib ko'ring."
                    ui.post { polling = false; Store.setPending(this, null); tgInfo.text = ""; tgButton.text = "Telegram orqali kirish"; fail(msg) }
                }
            } catch (_: Exception) { /* tarmoq uzilsa keyingi urinishda davom etadi */ }
            if (next) ui.postDelayed(pollTick, 2000)
        }
    }

    private fun redeem() {
        val code = pairInput.text.toString().trim()
        if (code.length < 10) { pairStatus.text = "Kod 10 ta belgidan iborat"; return }
        pairButton.isEnabled = false
        pairStatus.setTextColor(Color.parseColor("#A8A8B8")); pairStatus.text = "Ulanmoqda…"
        thread {
            try {
                val r = Api.redeem(code)
                val session = r.getString("session")
                ui.post {
                    Store.setSession(this, session)
                    pairInput.setText("")
                    pairButton.isEnabled = true
                    showApp(reload = true)
                }
            } catch (e: Api.ApiException) {
                ui.post { fail(e.message ?: "Xato") }
            } catch (e: Exception) {
                ui.post { fail("Internetga ulanib bo'lmadi. Aloqani tekshiring.") }
            }
        }
    }

    private fun fail(msg: String) {
        pairButton.isEnabled = true
        pairStatus.setTextColor(Color.parseColor("#FF8A8A"))
        pairStatus.text = msg
    }

    // ------------------------------------------------------------------ oflayn ekran
    private fun buildOffline() {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            setBackgroundColor(bg); setPadding(dp(28), dp(28), dp(28), dp(28))
        }
        col.addView(TextView(this).apply {
            text = "Internet yo'q"; textSize = 20f; setTextColor(Color.WHITE); gravity = Gravity.CENTER
            setTypeface(typeface, Typeface.BOLD)
        })
        col.addView(TextView(this).apply {
            text = "Server bulutda ishlayapti, lekin telefoningiz unga ulana olmadi. Aloqani tekshirib qayta urinib ko'ring."
            textSize = 14f; setTextColor(Color.parseColor("#A8A8B8")); gravity = Gravity.CENTER; setPadding(0, dp(10), 0, dp(20))
        })
        col.addView(Button(this).apply {
            text = "Qayta urinish"; setTextColor(Color.WHITE); setBackgroundColor(accent)
            setOnClickListener { offlineView.visibility = View.GONE; loadApp() }
        }, LinearLayout.LayoutParams(dp(220), dp(48)))
        offlineView = col
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        col.visibility = View.GONE
    }

    // ------------------------------------------------------------------ boshqaruv (WebView)
    @SuppressLint("SetJavaScriptEnabled")
    private fun showApp(reload: Boolean = false) {
        pairView.visibility = View.GONE
        offlineView.visibility = View.GONE
        var w = web
        if (w == null) {
            w = WebView(this).apply {
                setBackgroundColor(bg)
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = true
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    userAgentString = "$userAgentString MakhsudovAndroid/${BuildConfig.VERSION_NAME}"
                }
                addJavascriptInterface(Bridge(), "MakhsudovNative")
                webViewClient = client
                webChromeClient = chrome
            }
            root.addView(w, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            root.addView(progress)
            web = w
            loadApp()
        } else {
            w.visibility = View.VISIBLE
            if (reload) loadApp()
        }
    }

    private fun online(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun loadApp() {
        val w = web ?: return
        // Internet yo'q bo'lsa oxirgi saqlangan sahifa va holat ko'rsatiladi (server bulutda, kompyuter o'chiq bo'lsa ham ishlaydi)
        w.settings.cacheMode = if (online()) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_CACHE_ELSE_NETWORK
        w.loadUrl(Api.base + "/app")
    }

    private val client = object : WebViewClient() {
        private val host = Uri.parse(BuildConfig.CLOUD_URL).host

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.host == host) return false
            try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (_: Exception) { /* */ }
            return true
        }

        // Telegram skripti Telegramdan tashqarida kerak emas; internet bo'lmasa sahifani to'xtatib qo'ymasin
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val h = request.url.host ?: return null
            if (h == "telegram.org" || h.endsWith(".telegram.org")) {
                return WebResourceResponse("text/javascript", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return null
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                progress.visibility = View.GONE
                offlineView.visibility = View.VISIBLE
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            progress.visibility = View.GONE
            if (pendingShare != null) { injectShare(); ui.postDelayed({ injectShare() }, 1800) }
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            progress.progress = newProgress
            progress.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
        }

        override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            AlertDialog.Builder(this@MainActivity).setMessage(message)
                .setPositiveButton("Ha") { _, _ -> result.confirm() }
                .setNegativeButton("Yo'q") { _, _ -> result.cancel() }
                .setOnCancelListener { result.cancel() }.show()
            return true
        }

        override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            AlertDialog.Builder(this@MainActivity).setMessage(message)
                .setPositiveButton("OK") { _, _ -> result.confirm() }
                .setOnCancelListener { result.confirm() }.show()
            return true
        }
    }

    /** Boshqa ilovadan «Ulashish» bilan kelgan matn «Buyruq» bo'limiga tushadi. */
    private fun injectShare() {
        val t = pendingShare ?: return
        web?.evaluateJavascript(
            "(function(t){var b=document.querySelector('[data-tab=cmd]');var x=document.getElementById('cmdText');" +
                "if(!b||!x)return 0;b.click();x.value=t;x.focus();return 1})(${JSONObject.quote(t)})"
        ) { r -> if (r == "1") pendingShare = null }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val w = web
        when {
            offlineView.visibility == View.VISIBLE -> super.onBackPressed()
            w != null && w.visibility == View.VISIBLE && w.canGoBack() -> w.goBack()
            else -> super.onBackPressed()
        }
    }

    override fun onResume() {
        super.onResume()
        web?.onResume()
        if (Store.session(this).isBlank() && pairView.visibility == View.VISIBLE) resumePending()
    }

    override fun onPause() {
        web?.onPause()
        super.onPause()
    }

    // ------------------------------------------------------------------ yangilanish
    private fun autoCheckUpdate() {
        val now = System.currentTimeMillis()
        if (now - Store.lastUpdateCheck(this) < 6 * 3600_000L) return
        Store.setLastUpdateCheck(this, now)
        checkUpdate(manual = false)
    }

    private fun checkUpdate(manual: Boolean) {
        thread {
            try {
                val r = Updater.fetchLatest()
                ui.post {
                    when {
                        r == null || !Updater.isNewer(r) -> if (manual) toast("Eng yangi versiya o'rnatilgan (${BuildConfig.VERSION_NAME})")
                        else -> askUpdate(r)
                    }
                }
            } catch (e: Exception) {
                if (manual) ui.post { toast("Yangilanishni tekshirib bo'lmadi: ${e.message}") }
            }
        }
    }

    private fun askUpdate(r: AndroidRelease) {
        if (isFinishing) return
        val msg = buildString {
            append("Yangi versiya: ${r.versionName}\n")
            if (r.size > 0) append("Hajmi: %.1f MB\n".format(r.size / 1048576.0))
            if (r.changelog.isNotEmpty()) append("\n").append(r.changelog.joinToString("\n") { "• $it" })
        }
        AlertDialog.Builder(this).setTitle("Yangilanish bor").setMessage(msg)
            .setPositiveButton("Yangilash") { _, _ -> downloadAndInstall(r) }
            .setNegativeButton(if (r.urgent) "Keyinroq (zarur)" else "Keyinroq", null)
            .show()
    }

    private fun downloadAndInstall(r: AndroidRelease) {
        val dlg = AlertDialog.Builder(this).setTitle("Yuklanmoqda…").setMessage("0%").setCancelable(false).show()
        thread {
            try {
                val f = Updater.download(this, r) { p -> ui.post { dlg.setMessage("$p%") } }
                ui.post {
                    dlg.dismiss()
                    if (!Updater.install(this, f)) toast("«Shu manbadan o'rnatishga ruxsat» ni yoqing, so'ng qayta «Yangilash» ni bosing", long = true)
                }
            } catch (e: Exception) {
                ui.post { dlg.dismiss(); toast(e.message ?: "Yuklashda xato", long = true) }
            }
        }
    }

    // ------------------------------------------------------------------ sahifa ↔ ilova ko'prigi
    private inner class Bridge {
        @JavascriptInterface fun getSession(): String = Store.session(this@MainActivity)
        @JavascriptInterface fun appVersion(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun showPairing() = ui.post { signOut("") }
        @JavascriptInterface fun sessionExpired() = ui.post { signOut("Sessiya tugagan. Telegramdan yangi ulash kodini oling.") }
        @JavascriptInterface fun logout() = ui.post { signOut("") }
        @JavascriptInterface fun checkUpdate() { ui.post { this@MainActivity.checkUpdate(manual = true) } }
    }

    private fun signOut(message: String) {
        Store.setSession(this, null)
        Store.setLastNotified(this, 0)
        WebStorage.getInstance().deleteAllData()
        web?.clearCache(true)
        showPairing(message)
    }

    private fun toast(t: String, long: Boolean = false) =
        Toast.makeText(this, t, if (long) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
}
