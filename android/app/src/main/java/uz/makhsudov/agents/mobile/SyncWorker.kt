package uz.makhsudov.agents.mobile

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Ilova yopiq bo'lsa ham 15 daqiqada bir: kompyuterda (yoki telefondan berilgan) ish tugaganini
 * va yangi APK chiqqanini bildirishnoma bilan aytadi. Server bulutda, kompyuter o'chiq bo'lsa ham javob beradi.
 */
class SyncWorker(private val ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        val session = Store.session(ctx)
        if (session.isBlank()) return Result.success()
        try {
            val me = Api.get("/api/me", session)
            val list = me.optJSONArray("instances")
            if (list != null && list.length() > 0) {
                val id = list.getJSONObject(0).optString("id")
                val view = Api.get("/api/state?i=$id", session)
                val history = view.optJSONObject("state")?.optJSONArray("history")
                val first = Store.lastNotified(ctx) == 0L
                var newest = Store.lastNotified(ctx)
                if (history != null) {
                    for (i in 0 until history.length()) {
                        val h = history.optJSONObject(i) ?: continue
                        val end = h.optLong("endedAt", 0)
                        if (end <= Store.lastNotified(ctx)) continue
                        newest = maxOf(newest, end)
                        if (first || h.optString("status") == "cancelled") continue
                        val ok = h.optString("status") == "done"
                        Notifier.show(ctx, (end % Int.MAX_VALUE).toInt(), if (ok) "✅ Vazifa tugadi" else "❌ Vazifada xato", h.optString("text").take(180))
                    }
                }
                Store.setLastNotified(ctx, newest)
            }
        } catch (e: Api.ApiException) {
            if (e.status == 401) Store.setSession(ctx, null)
        } catch (_: Exception) { /* tarmoq yo'q: keyingi safar */ }

        try {
            val r = Updater.fetchLatest()
            if (r != null && Updater.isNewer(r) && Store.updateNotified(ctx) < r.versionCode) {
                Notifier.show(ctx, 7001, "Yangi versiya ${r.versionName}", "Ilovani ochib «Sozlash» bo'limidan yangilang.")
                Store.setUpdateNotified(ctx, r.versionCode)
            }
        } catch (_: Exception) { /* */ }
        return Result.success()
    }

    companion object {
        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("mk-sync", ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}
