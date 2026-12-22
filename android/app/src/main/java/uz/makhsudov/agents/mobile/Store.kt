package uz.makhsudov.agents.mobile

import android.content.Context

/** Telefonda saqlanadigan kichik holat (faqat shu ilova ko'ra oladi). Sessiya kaliti ham shu yerda. */
object Store {
    private fun p(c: Context) = c.getSharedPreferences("mk", Context.MODE_PRIVATE)

    fun session(c: Context): String = p(c).getString("session", "") ?: ""
    fun setSession(c: Context, s: String?) {
        p(c).edit().apply { if (s.isNullOrBlank()) remove("session") else putString("session", s) }.apply()
    }

    /** Telegram orqali kirish: kutilayotgan so'rov (jarayon o'chsa ham davom etadi). Format: nonce|check|tgUrl|url|expiresAt */
    fun pending(c: Context): List<String>? {
        val v = p(c).getString("pending", null) ?: return null
        val a = v.split("|")
        if (a.size != 5) return null
        if ((a[4].toLongOrNull() ?: 0L) < System.currentTimeMillis()) { setPending(c, null); return null }
        return a
    }
    fun setPending(c: Context, v: List<String>?) {
        p(c).edit().apply { if (v == null) remove("pending") else putString("pending", v.joinToString("|")) }.apply()
    }

    /** Oxirgi bildirilgan ish tugash vaqti (ms): shundan keyingilar uchun bildirishnoma beriladi. */
    fun lastNotified(c: Context): Long = p(c).getLong("lastNotified", 0L)
    fun setLastNotified(c: Context, v: Long) = p(c).edit().putLong("lastNotified", v).apply()

    /** Bildirishnoma berilgan eng yangi APK versiyasi (bir versiya uchun bir marta). */
    fun updateNotified(c: Context): Int = p(c).getInt("updateNotified", 0)
    fun setUpdateNotified(c: Context, v: Int) = p(c).edit().putInt("updateNotified", v).apply()

    fun lastUpdateCheck(c: Context): Long = p(c).getLong("lastUpdateCheck", 0L)
    fun setLastUpdateCheck(c: Context, v: Long) = p(c).edit().putLong("lastUpdateCheck", v).apply()
}
