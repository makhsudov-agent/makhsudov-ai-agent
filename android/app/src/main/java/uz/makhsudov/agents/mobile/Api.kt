package uz.makhsudov.agents.mobile

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Bulut serveri (Windows dasturi bilan bir xil) bilan aloqa. */
object Api {
    class ApiException(val status: Int, message: String) : Exception(message)

    val base: String get() = BuildConfig.CLOUD_URL.trimEnd('/')

    fun request(method: String, path: String, body: JSONObject? = null, session: String? = null): JSONObject {
        val c = URL(base + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 15000
            c.readTimeout = 20000
            c.setRequestProperty("accept", "application/json")
            c.setRequestProperty("user-agent", "MakhsudovAI-Android/${BuildConfig.VERSION_NAME}")
            if (!session.isNullOrBlank()) c.setRequestProperty("authorization", "Bearer $session")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("content-type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = c.responseCode
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (code !in 200..299 || json.optBoolean("ok", true).not()) {
                throw ApiException(code, json.optString("error").ifBlank { "Server xatosi ($code)" })
            }
            return json
        } finally {
            c.disconnect()
        }
    }

    fun get(path: String, session: String? = null) = request("GET", path, null, session)

    /** Telegram orqali kirishni boshlaydi: bir martalik kalit va botga havola. */
    fun mobileStart(): JSONObject = request("POST", "/api/mobile/start", JSONObject())

    /** Foydalanuvchi botda tasdiqlaganini so'raydi: status wait yoki ok (+session). */
    fun mobilePoll(nonce: String): JSONObject = request("GET", "/api/mobile/poll?nonce=" + java.net.URLEncoder.encode(nonce, "UTF-8"))

    /** Ulash kodini sessiyaga almashtiradi. */
    fun redeem(code: String): JSONObject = request("POST", "/api/pair/redeem", JSONObject().put("code", code))
}
