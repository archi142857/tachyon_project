// 지금 · 다음 위젯(11-27 사람 B-27 '위젯 늘리기', 홈 화면 2×2): 지금 하고 있는 일정(끝 시각까지) 또는 다음 일정 하나를 크게 + 그다음 하나.
//
// 목록은 오늘 일정 위젯과 같은 저장분(WidgetStore.EVENTS — 오늘 · 내일, 받기는 WidgetRefresh: 30분마다 · 새로고침 · 앱을 나갈 때).
// 종일 일정은 빼고 시각 있는 일정만. 오늘 남은 것이 없으면 내일 첫 일정('내일 09:00'), 그것도 없으면 '남은 일정이 없어요'.
// 지금 → 다음이 바뀌는 때(시작 · 끝)와 자정에 다시 그리도록 알람 하나(정확하지 않은 알람 — 몇 분 늦을 수 있다. 권한 필요 없음).
// 누르면 앱 열기. 머리의 새로고침은 일정 위젯과 같은 받기.
package com.tachyonproject.app.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import com.tachyonproject.app.R
import org.json.JSONArray
import org.json.JSONObject

class NextWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        draw(context, appWidgetManager, appWidgetIds)
        val pending = goAsync()
        WidgetRefresh.start(context, arrayOf(WidgetStore.EVENTS)) { pending.finish() }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            WidgetRefresh.ACTION_REFRESH -> {
                val pending = goAsync()
                WidgetRefresh.start(context, arrayOf(WidgetStore.EVENTS)) { pending.finish() }
            }
            ACTION_TICK -> redrawAll(context)
        }
    }

    override fun onDisabled(context: Context) {
        // 마지막 위젯을 치웠으면 알람도 지운다
        context.getSystemService(AlarmManager::class.java)?.cancel(tickIntent(context))
    }

    /** 고른 것: now = 지금 하는 중, first = 크게 보일 것, then = 그다음(없으면 null) */
    class Pick(val now: Boolean, val first: JSONObject, val then: JSONObject?)

    companion object {
        const val ACTION_TICK = "com.tachyonproject.app.widget.NEXT_TICK"

        private fun startOf(e: JSONObject) = kstMillis(e.optString("start"))

        /** 끝 시각이 없으면 시작 + 1시간(서버 · 화면 · 오늘 일정 위젯과 같은 규칙) */
        private fun endOf(e: JSONObject) = e.str("end")?.let(::kstMillis) ?: (startOf(e) + 3_600_000)

        /** 종일(날짜만, 또는 0시에 시작해 24시간 배수 — TodayWidgetService와 같은 셈)은 '지금 · 다음'에 넣지 않는다 */
        private fun timed(e: JSONObject): Boolean {
            val start = e.optString("start")
            if (start.length <= 10) return false
            val end = e.str("end") ?: return true
            val len = kstMillis(end) - kstMillis(start)
            return !(clock(start) == "00:00" && len >= DAY_MS && len % DAY_MS == 0L)
        }

        /** 지금 하는 일정(여럿이면 먼저 끝나는 것) 또는 다음 일정, 그리고 그다음. 순수 함수(시험이 바로 본다) */
        fun pick(all: JSONArray, now: Long): Pick? {
            val list = (0 until all.length()).mapNotNull { all.optJSONObject(it) }.filter(::timed)
            val running = list.filter { startOf(it) <= now && endOf(it) > now }.minByOrNull(::endOf)
            val ahead = list.filter { startOf(it) > now }.sortedBy(::startOf)
            if (running != null) return Pick(true, running, ahead.firstOrNull())
            val next = ahead.firstOrNull() ?: return null
            return Pick(false, next, ahead.getOrNull(1))
        }

        /** 다음에 다시 그릴 때: 가장 가까운 시작 · 끝(지금 뒤), 없으면 내일 0시 */
        fun nextTick(all: JSONArray, now: Long): Long {
            var at = kstMillis(kstDate(1))
            for (k in 0 until all.length()) {
                val e = all.optJSONObject(k) ?: continue
                if (!timed(e)) continue
                for (t in longArrayOf(startOf(e), endOf(e))) if (t > now && t < at) at = t
            }
            return at + 1000 // 경계를 막 지난 때 그린다
        }

        /** 머리 글: '지금 · 15:15까지' · '다음 · 14:00' · '내일 · 09:00' · '11/29(토) · 10:00' */
        fun label(c: Context, p: Pick, now: Long): String {
            if (p.now) return c.getString(R.string.widget_next_now, kstClock(endOf(p.first)))
            val start = p.first.optString("start")
            val day = start.substring(0, 10)
            return when (day) {
                kstDate() -> c.getString(R.string.widget_next_next, clock(start))
                kstDate(1) -> c.getString(R.string.widget_next_tomorrow, clock(start))
                else -> "${kstMonthDay(startOf(p.first))} · ${clock(start)}"
            }
        }

        fun draw(c: Context, m: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            val all = WidgetStore.list(c, WidgetStore.EVENTS)
            val now = System.currentTimeMillis()
            val p = pick(all, now)
            val status = WidgetStore.status(c, WidgetStore.EVENTS)
            for (id in ids) {
                val v = RemoteViews(c.packageName, R.layout.widget_next)
                if (p == null) {
                    v.setViewVisibility(R.id.widget_next_body, View.GONE)
                    v.setViewVisibility(R.id.widget_empty, View.VISIBLE)
                    val empty = when (status) {
                        WidgetStore.LOGIN -> R.string.widget_login
                        "" -> R.string.widget_loading
                        else -> R.string.widget_next_empty
                    }
                    v.setTextViewText(R.id.widget_empty, c.getString(empty))
                    v.setTextViewText(R.id.widget_title, c.getString(R.string.widget_next_label))
                } else {
                    v.setViewVisibility(R.id.widget_next_body, View.VISIBLE)
                    v.setViewVisibility(R.id.widget_empty, View.GONE)
                    v.setTextViewText(R.id.widget_title, label(c, p, now))
                    v.setTextViewText(R.id.widget_next_title, p.first.optString("title"))
                    val start = p.first.optString("start")
                    val time = "${clock(start)}~${kstClock(endOf(p.first))}"
                    val place = p.first.str("place")
                    v.setTextViewText(R.id.widget_next_meta, if (place.isNullOrBlank()) time else "$time · $place")
                    val then = p.then
                    if (then != null) {
                        v.setViewVisibility(R.id.widget_next_then, View.VISIBLE)
                        val thenStart = then.optString("start")
                        val thenDay = if (thenStart.startsWith(kstDate())) "" else "${kstMonthDay(startOf(then))} "
                        v.setTextViewText(R.id.widget_next_then, c.getString(R.string.widget_next_then, "$thenDay${clock(thenStart)}", then.optString("title")))
                    } else {
                        v.setViewVisibility(R.id.widget_next_then, View.GONE)
                    }
                }
                val open = PendingIntent.getActivity(c, 2, WidgetRefresh.openAppIntent(c), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                v.setOnClickPendingIntent(R.id.widget_next, open)
                val refresh = Intent(c, NextWidget::class.java).setAction(WidgetRefresh.ACTION_REFRESH)
                v.setOnClickPendingIntent(R.id.widget_refresh, PendingIntent.getBroadcast(c, 2, refresh, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                m.updateAppWidget(id, v)
            }
            // 다음 경계(시작 · 끝 · 자정)에 다시 그리기. 정확하지 않은 알람이라 권한이 필요 없다(몇 분 늦을 수 있음)
            try {
                c.getSystemService(AlarmManager::class.java)?.set(AlarmManager.RTC, nextTick(all, now), tickIntent(c))
            } catch (e: Exception) {
                // 알람을 못 걸면 30분마다 받기 때 다시 그려진다
            }
        }

        private fun tickIntent(c: Context): PendingIntent =
            PendingIntent.getBroadcast(c, 7402, Intent(c, NextWidget::class.java).setAction(ACTION_TICK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        fun redrawAll(c: Context) {
            val m = AppWidgetManager.getInstance(c) ?: return
            draw(c, m, m.getAppWidgetIds(ComponentName(c, NextWidget::class.java)))
        }
    }
}
