// 오늘 일정 위젯의 목록 공장. 저장된 목록(WidgetStore)만 읽는다 — 네트워크는 WidgetRefresh가 한다.
//
// 1. 오늘(한국 날짜)과 겹치는 것만 남긴다 — 서버 질의(worker/7_items.js listEvents)와 같은 글자 비교.
//    인터넷이 끊긴 채 날이 바뀌어도 어제 일정이 '오늘'로 보이지 않게. 오늘 0시에 딱 끝나는 것(어젯밤 22:00–24:00)은 뺀다.
// 2. 종일(날짜만, 또는 0시에 시작해 24시간 배수 — 화면 web/src/layout.js isAllDay와 같게) 먼저, 그다음 시작 시각 순.
// 3. 한 줄 = '종일' 또는 '10:00–11:15' + '제목 · 장소'. 어제부터 · 내일까지 이어지면 오늘 칸으로 잘라
//    '00:00–02:00' · '22:00–24:00'(화면 오늘 타임라인과 같게). 이미 끝난 일정은 흐린 줄(widget_row_event_past, TalkBack에는 '끝남').
package com.tachyonproject.app.widget

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import com.tachyonproject.app.R
import org.json.JSONObject

class TodayWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsService.RemoteViewsFactory = Rows(applicationContext)

    private class Rows(private val c: Context) : RemoteViewsService.RemoteViewsFactory {
        private var events: List<JSONObject> = emptyList()
        private var now = 0L
        private var dayStart = 0L // 오늘 0시(한국)

        override fun onCreate() {}

        override fun onDataSetChanged() {
            val today = kstDate()
            val tomorrow = kstDate(1)
            now = System.currentTimeMillis()
            dayStart = kstMillis(today)
            val all = WidgetStore.list(c, WidgetStore.EVENTS)
            events = (0 until all.length())
                .mapNotNull { all.optJSONObject(it) }
                .filter { overlaps(it, today, tomorrow) }
                .sortedWith(compareBy<JSONObject>({ !isAllDay(it) }, { it.optString("start") }))
        }

        override fun onDestroy() {}

        override fun getCount(): Int = events.size

        override fun getViewAt(position: Int): RemoteViews {
            val e = events.getOrNull(position) ?: return RemoteViews(c.packageName, R.layout.widget_row_event)
            val start = e.optString("start")
            val end = e.str("end")
            val allDay = isAllDay(e)
            // 끝 시각이 없으면 시작 + 1시간(서버·화면과 같은 규칙)
            val endMs = end?.let(::kstMillis) ?: (kstMillis(start) + 3_600_000)
            val ended = !allDay && endMs <= now
            val v = RemoteViews(c.packageName, if (ended) R.layout.widget_row_event_past else R.layout.widget_row_event)

            // 오늘 칸으로 자른다: 어제부터면 '00:00', 내일까지 이어지면 '24:00'
            val from = if (kstMillis(start) < dayStart) "00:00" else clock(start)
            val endClock = if (end != null && endMs >= dayStart + DAY_MS) "24:00" else end?.let { clock(it) }.orEmpty()
            val time = when {
                allDay -> c.getString(R.string.widget_all_day)
                endClock.isEmpty() -> from
                else -> "$from~$endClock"
            }
            val title = e.optString("title")
            val place = e.str("place")
            val shown = if (place.isNullOrBlank()) title else "$title · $place"
            v.setTextViewText(R.id.widget_row_meta, time)
            v.setTextViewText(R.id.widget_row_title, shown)
            if (ended) v.setContentDescription(R.id.widget_row, c.getString(R.string.widget_event_ended, time, shown)) // 흐린 색만으로는 TalkBack이 모른다
            v.setOnClickFillInIntent(R.id.widget_row, Intent())
            return v
        }

        override fun getLoadingView(): RemoteViews? = null

        override fun getViewTypeCount(): Int = 2 // widget_row_event · widget_row_event_past

        override fun getItemId(position: Int): Long = events.getOrNull(position)?.optLong("id") ?: position.toLong()

        override fun hasStableIds(): Boolean = true

        /** [오늘 0시, 내일 0시)와 겹치나. '2026-11-15' < '2026-11-15T10:00…' 이라 종일·시각이 섞여도 글자 비교로 맞다.
         *  끝만 시각으로 본다: 글자로는 '…T00:00' > '2026-11-15'라 오늘 0시에 딱 끝난 것도 겹친다고 나온다 */
        private fun overlaps(e: JSONObject, today: String, tomorrow: String): Boolean {
            val start = e.optString("start")
            val end = e.str("end") ?: start
            return start < tomorrow && (kstMillis(end) > dayStart || start >= today)
        }

        /** 종일: 날짜만이거나, 0시에 시작해 24시간 배수로 끝나는 것(화면 web/src/layout.js isAllDay와 같게) */
        private fun isAllDay(e: JSONObject): Boolean {
            val start = e.optString("start")
            if (start.length <= 10) return true
            val end = e.str("end") ?: return false
            val len = kstMillis(end) - kstMillis(start)
            return clock(start) == "00:00" && len >= DAY_MS && len % DAY_MS == 0L
        }
    }
}
