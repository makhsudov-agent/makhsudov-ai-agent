package uz.makhsudov.agents.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * APK yangilanishi. Windows dasturi bilan bir manifest (`/api/update/manifest`): undagi `android` bo'limi.
 * Yuklangan fayl SHA-256 bilan tekshiriladi; Android o'zi ham faqat shu ilovaning o'z imzosi bilan imzolangan APK'ni qabul qiladi.
 */
data class AndroidRelease(
    val versionName: String,
    val versionCode: Int,
    val apkUrl: String,
    val sha256: String,
    val size: Long,
    val changelog: List<String>,
    val urgent: Boolean,
)

object Updater {
    /** Manifestdan Android bo'limini oladi; yo'q yoki noto'g'ri bo'lsa null. */
    fun fetchLatest(): AndroidRelease? {
        val m = Api.get("/api/update/manifest")
        val a = m.optJSONObject("android") ?: return null
        val url = a.optString("apkUrl")
        val sha = a.optString("sha256").lowercase()
        val code = a.optInt("versionCode", 0)
        if (code <= 0 || !url.startsWith("https://") || !Regex("^[0-9a-f]{64}$").matches(sha)) return null
        val log = a.optJSONArray("changelog")
        return AndroidRelease(
            versionName = a.optString("versionName"),
            versionCode = code,
            apkUrl = url,
            sha256 = sha,
            size = a.optLong("size", 0),
            changelog = (0 until (log?.length() ?: 0)).map { log!!.optString(it) }.filter { it.isNotBlank() }.take(12),
            urgent = a.optBoolean("urgent", false),
        )
    }

    fun isNewer(r: AndroidRelease) = r.versionCode > BuildConfig.VERSION_CODE

    /** APK'ni yuklab, SHA-256 ni tekshiradi. Noto'g'ri bo'lsa fayl o'chiriladi va xato qaytadi. */
    fun download(ctx: Context, r: AndroidRelease, onProgress: (Int) -> Unit): File {
        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val out = File(dir, "makhsudov-ai-agent-${r.versionName}.apk")
        val c = URL(r.apkUrl).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 20000
            c.readTimeout = 30000
            if (c.responseCode != 200) throw IllegalStateException("Yuklab bo'lmadi (HTTP ${c.responseCode})")
            val total = c.contentLengthLong.takeIf { it > 0 } ?: r.size
            val md = MessageDigest.getInstance("SHA-256")
            var done = 0L
            var last = -1
            c.inputStream.use { input ->
                out.outputStream().use { o ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        o.write(buf, 0, n); md.update(buf, 0, n); done += n
                        if (total > 0) {
                            val pct = (done * 100 / total).toInt().coerceIn(0, 100)
                            if (pct != last) { last = pct; onProgress(pct) }
                        }
                    }
                }
            }
            val actual = md.digest().joinToString("") { "%02x".format(it) }
            if (actual != r.sha256) {
                out.delete()
                throw IllegalStateException("Yuklangan fayl SHA-256 si mos kelmadi: yangilanish bekor qilindi")
            }
            return out
        } finally {
            c.disconnect()
        }
    }

    /** O'rnatishni ochadi. «Noma'lum manbalar» ruxsati bo'lmasa avval sozlama oynasini ochadi (false). */
    fun install(ctx: Context, apk: File): Boolean {
        if (!ctx.packageManager.canRequestPackageInstalls()) {
            ctx.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            return false
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", apk)
        ctx.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        return true
    }
}
