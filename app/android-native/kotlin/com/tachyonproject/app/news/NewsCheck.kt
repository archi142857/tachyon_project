// eTL 새 소식 폰 알림(11-27 사람 B-27 "알림 · 제출 확인"): 서버가 eTL을 받을 때 적어 둔 새 소식(worker/17_news.js)을 읽어 켠 종류만 폰 알림으로.
//
// 흐름: 내 설정에서 켜면 화면(web/src/news.js)이 TachyonNews.start({ after })를 부른다 → NewsJob이 30분쯤마다(안드로이드가 정함, 인터넷이 있을 때)
//   GET /api/news?after=<마지막 번호> (앱 로그인 쿠키, widget/TachyonApi) → 켠 종류(서버 kinds)의 새 소식만 알림 → 마지막 번호를 적는다.
// 한 번에 4개까지는 하나씩, 더 많으면 'eTL 새 소식 N개' 하나로. 성적은 점수 없이 '나왔어요'만(잠금 화면에 보일 수 있어서).
// 로그인이 풀렸거나 인터넷이 없으면 아무것도 하지 않고 다음 차례에 다시.
package com.tachyonproject.app.news

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.tachyonproject.app.R
import com.tachyonproject.app.widget.KST
import com.tachyonproject.app.widget.TachyonApi
import com.tachyonproject.app.widget.str
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

object NewsCheck {
    private const val PREFS = "tachyon_news"
    private const val CHANNEL = "tachyon_etl_news"
    private const val BASE_ID = 7400
    private const val ONE_BY_ONE = 4

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun on(c: Context): Boolean = prefs(c).getBoolean("on", false)

    fun last(c: Context): Int = prefs(c).getInt("last", 0)

    /** 켜기: 지금까지의 소식은 건너뛴다(after = 화면이 받은 마지막 번호) */
    fun turnOn(c: Context, after: Int) {
        prefs(c).edit().putBoolean("on", true).putInt("last", maxOf(after, last(c))).apply()
    }

    fun turnOff(c: Context) {
        prefs(c).edit().putBoolean("on", false).apply()
    }

    /** 새 소식을 읽어 알림 → 띄운 수. 메인 스레드에서 부르지 않는다(NewsJob 일꾼 스레드 · 플러그인 check) */
    fun run(c: Context): Int {
        if (!on(c)) return 0
        val after = last(c)
        val r = try {
            TachyonApi.get(c, "/api/news?after=$after")
        } catch (e: Exception) {
            return 0 // 로그인 풀림(NotLoggedIn) · 인터넷 없음 · 서버 오류 — 다음 차례에
        }
        val kinds = HashSet<String>()
        r.optJSONArray("kinds")?.let { for (k in 0 until it.length()) kinds.add(it.optString(k)) }
        val list = r.optJSONArray("news")
        val show = ArrayList<JSONObject>()
        var top = after
        if (list != null) {
            for (k in 0 until list.length()) {
                val n = list.optJSONObject(k) ?: continue
                val id = n.optInt("id")
                if (id <= after) continue
                top = maxOf(top, id)
                if (n.optString("kind") in kinds) show.add(n)
            }
        }
        top = maxOf(top, r.optInt("last", top))
        prefs(c).edit().putInt("last", top).apply()
        if (show.isNotEmpty()) notify(c, show)
        return show.size
    }

    private fun notify(c: Context, news: List<JSONObject>) {
        val nm = NotificationManagerCompat.from(c)
        if (!nm.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL, "eTL 새 소식", NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = "새 과제, 마감 바뀜, 제출 확인, 성적, 공지, 강의자료 가운데 Tachyon 메뉴 → 알림에서 고른 것만 알려 줘요"
            (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(ch)
        }
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(c, BASE_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun post(id: Int, title: String, body: String) {
            val n = NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_tachyon)
                .setColor(0xFFFF5545.toInt())
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .build()
            try {
                nm.notify(id, n)
            } catch (e: SecurityException) {
                // 안드로이드 13부터 알림 권한이 없으면 막힌다(위 areNotificationsEnabled가 먼저 거른다)
            }
        }
        if (news.size > ONE_BY_ONE) {
            val names = news.take(3).joinToString(" · ") { headOf(it.optString("kind")) }
            post(BASE_ID, "eTL 새 소식 ${news.size}개", "$names … Tachyon에서 모두 볼 수 있어요")
            return
        }
        for (n in news) {
            val (title, body) = textOf(n)
            post(BASE_ID + 1 + n.optInt("id") % 50, title, body)
        }
    }

    /** 종류 → 머리 글(화면 web/src/news.js KIND_HEAD와 같게) */
    fun headOf(kind: String): String = when (kind) {
        "assignment" -> "새 과제"
        "due" -> "마감이 바뀌었어요"
        "submitted" -> "제출 확인 ✓"
        "missing" -> "제출 기록이 없어요"
        "graded" -> "성적이 나왔어요"
        "notice" -> "새 공지"
        "file" -> "새 강의자료"
        else -> "eTL 새 소식"
    }

    /** 소식 하나 → (제목, 본문). 화면 web/src/news.js newsText와 같은 말 */
    fun textOf(n: JSONObject): Pair<String, String> {
        val kind = n.optString("kind")
        val name = n.str("title") ?: "?"
        val course = n.str("course")
        val due = n.str("due")
        val head = headOf(kind)
        return when (kind) {
            "assignment" -> head to (if (due != null) "$name · 마감 ${whenText(due)}" else name)
            "due" -> head to "$name · ${n.str("prev_due")?.let { whenText(it) } ?: "마감 없음"} → ${due?.let { whenText(it) } ?: "마감 없음"}"
            "submitted" -> head to (n.str("submitted_at")?.let { "$name · ${whenText(it)} 제출" } ?: name)
            "missing" -> "마감이 지났는데 $head" to name
            "notice", "file" -> (if (course != null) "$head · $course" else head) to name
            else -> head to name
        }
    }

    private val WEEK = arrayOf("일", "월", "화", "수", "목", "금", "토")

    /** '2026-12-02T23:59:00+09:00' · '2026-12-02T23:59' → '12/2(수) 23:59', 날짜만이면 '12/2(수)' */
    fun whenText(iso: String): String {
        if (iso.length < 10) return iso
        val cal = Calendar.getInstance(KST)
        cal.clear()
        val y = iso.substring(0, 4).toIntOrNull() ?: return iso
        val m = iso.substring(5, 7).toIntOrNull() ?: return iso
        val d = iso.substring(8, 10).toIntOrNull() ?: return iso
        cal.set(y, m - 1, d)
        val day = "$m/$d(${WEEK[cal.get(Calendar.DAY_OF_WEEK) - 1]})"
        return if (iso.length >= 16) String.format(Locale.US, "%s %s", day, iso.substring(11, 16)) else day
    }
}
