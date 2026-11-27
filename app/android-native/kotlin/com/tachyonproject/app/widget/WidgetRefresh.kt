// 위젯 새로 받기 → 저장 → 다시 그리기. 두 위젯이 같이 쓰는 겉모양(card)도 여기서 만든다.
//
// 흐름: start/check → 일꾼 스레드 하나(차례대로, 메인 스레드 아님)
//         → TachyonApi로 받기 → WidgetStore에 저장(실패면 상태만: login / offline)
//         → redraw: 두 위젯 머리를 다시 그리고 notifyAppWidgetViewDataChanged → 목록 공장이 저장된 것을 다시 읽음.
// 할 일 체크: 저장된 목록에서 바로 빼서 그리고 → PATCH { done: true }(되면 그 할 일 폰 알림도 지움) → 실패하면 되돌리고 토스트 → 다시 받기.
package com.tachyonproject.app.widget

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import com.capacitorjs.plugins.localnotifications.NotificationStorage
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher
import com.tachyonproject.app.MainActivity
import com.tachyonproject.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

object WidgetRefresh {
    const val ACTION_REFRESH = "com.tachyonproject.app.widget.REFRESH"

    /** 목록 줄 누름 틀(fill-in을 받아야 해서 mutable). 31 아래는 원래 mutable이라 0 */
    val MUTABLE = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0

    // 받기·체크를 한 줄로 세운다(체크 직후 옛 목록이 덮어쓰지 않게)
    private val worker = Executors.newSingleThreadExecutor()

    // 줄에서 받기를 기다리는 종류. 같은 종류가 이미 기다리면 새 요청은 그 받기에 합친다(goAsync를 줄 뒤에 오래 잡지 않게)
    private val waiting = mutableSetOf<String>()

    /** kinds를 새로 받아 저장하고 두 위젯을 다시 그린다. done = 끝나면 부름(goAsync의 finish) */
    fun start(
        context: Context,
        kinds: Array<String> = arrayOf(WidgetStore.TASKS, WidgetStore.EVENTS),
        done: (() -> Unit)? = null,
    ) {
        val c = context.applicationContext
        val fresh = synchronized(waiting) { kinds.filter { waiting.add(it) } }
        if (fresh.isEmpty()) {
            done?.invoke() // 모두 이미 줄에 있음 → 그 받기가 다시 그린다
            return
        }
        worker.execute {
            try {
                fresh.forEach {
                    // 받기 시작하면 줄에서 뺀다: 그 뒤에 온 요청(화면이 방금 바꿈)은 새로 받는다
                    synchronized(waiting) { waiting.remove(it) }
                    if (placed(c, it)) fetch(c, it) // 홈 화면에 놓인 위젯만 받는다(놓으면 onUpdate가 다시 부른다)
                }
                redraw(c)
            } catch (e: Exception) {
                // 일꾼 스레드에서 던지면 앱이 죽는다. 다음 받기 때 바로잡힌다
            } finally {
                done?.invoke()
            }
        }
    }

    /** 할 일 하나 끝내기(WidgetTapActivity가 부름) */
    fun check(context: Context, taskId: Long) {
        val c = context.applicationContext
        worker.execute {
            try {
                val before = WidgetStore.list(c, WidgetStore.TASKS)
                WidgetStore.setList(c, WidgetStore.TASKS, without(before, taskId))
                redraw(c)
                try {
                    TachyonApi.patch(c, "/api/tasks/$taskId", JSONObject().put("done", true))
                    cancelNotify(c, taskId)
                } catch (e: Exception) {
                    WidgetStore.setList(c, WidgetStore.TASKS, before) // 못 끝냈으면 다시 보이게
                    // 줄이 왜 다시 나타났는지 말한다(누름을 받는 WidgetTapActivity는 화면이 없다)
                    Handler(Looper.getMainLooper()).post { Toast.makeText(c, R.string.widget_check_failed, Toast.LENGTH_SHORT).show() }
                }
                fetch(c, WidgetStore.TASKS)
                redraw(c)
            } catch (e: Exception) {
                // 일꾼 스레드에서 던지면 앱이 죽는다. 다음 받기 때 바로잡힌다
            }
        }
    }

    private fun fetch(c: Context, kind: String) {
        try {
            val list = if (kind == WidgetStore.TASKS) {
                TachyonApi.get(c, "/api/tasks?limit=8").getJSONArray("tasks")
            } else {
                // 내일치까지 받아 둔다: 자정 뒤 받기가 실패해도 '오늘' 일정이 남게(오늘 칸은 TodayWidgetService가 거른다)
                TachyonApi.get(c, "/api/events?from=${kstDate()}&to=${kstDate(2)}").getJSONArray("events")
            }
            WidgetStore.save(c, kind, list)
        } catch (e: TachyonApi.NotLoggedIn) {
            WidgetStore.setStatus(c, kind, WidgetStore.LOGIN)
        } catch (e: Exception) {
            WidgetStore.setStatus(c, kind, WidgetStore.OFFLINE)
        }
    }

    private fun without(list: JSONArray, taskId: Long): JSONArray {
        val out = JSONArray()
        for (i in 0 until list.length()) {
            val t = list.optJSONObject(i) ?: continue
            if (t.optLong("id") != taskId) out.put(t)
        }
        return out
    }

    /** 끝낸 할 일의 폰 알림을 지운다: 리마인드 · 마감 임박(10001 + 2·id) · 미룬 것(-(10001 + 2·id)) — 번호는 web/src/native.js와 같다.
     *  화면은 앱을 열 때에야 다시 잡아서, 위젯으로만 끝내면 그 전에 울린다. 잡은 LocalNotifications 플러그인의 cancel처럼
     *  예약(요청 코드 = 알림 번호, 깃발도 플러그인과 같게 31부터 MUTABLE) · 저장(폰을 다시 켜면 되살리는 목록)을 지우고, 떠 있는 것도 내린다 */
    private fun cancelNotify(c: Context, taskId: Long) {
        try {
            val n = (10001 + 2 * taskId).toInt()
            for (id in intArrayOf(n, -n)) {
                val alarm = PendingIntent.getBroadcast(c, id, Intent(c, TimedNotificationPublisher::class.java), PendingIntent.FLAG_NO_CREATE or MUTABLE)
                if (alarm != null) {
                    c.getSystemService(AlarmManager::class.java)?.cancel(alarm)
                    alarm.cancel()
                }
                NotificationStorage(c).deleteNotification(id.toString())
                c.getSystemService(NotificationManager::class.java)?.cancel(id)
            }
        } catch (e: Exception) {
            // 플러그인 속을 따라 한 것이라 어긋나도 끝내기는 그대로 둔다(앱을 열면 다시 잡으며 바로잡힌다)
        }
    }

    /** 홈 화면에 이 종류의 위젯이 하나라도 놓였나(일정은 오늘 일정 · 지금 · 다음(11-27) 두 위젯이 같이 쓴다) */
    private fun placed(c: Context, kind: String): Boolean {
        val m = AppWidgetManager.getInstance(c) ?: return false
        val providers = if (kind == WidgetStore.TASKS) listOf(TasksWidget::class.java) else listOf(TodayWidget::class.java, NextWidget::class.java)
        return providers.any { m.getAppWidgetIds(ComponentName(c, it))?.isNotEmpty() == true }
    }

    /** 홈 화면에 놓인 위젯(할 일 · 오늘 일정 · 지금 · 다음)을 모두 다시 그린다 */
    fun redraw(c: Context) {
        val m = AppWidgetManager.getInstance(c) ?: return // 위젯 기능이 없는 기기
        val tasks = m.getAppWidgetIds(ComponentName(c, TasksWidget::class.java))
        TasksWidget.draw(c, m, tasks)
        m.notifyAppWidgetViewDataChanged(tasks, R.id.widget_list)
        val today = m.getAppWidgetIds(ComponentName(c, TodayWidget::class.java))
        TodayWidget.draw(c, m, today)
        m.notifyAppWidgetViewDataChanged(today, R.id.widget_list)
        NextWidget.draw(c, m, m.getAppWidgetIds(ComponentName(c, NextWidget::class.java))) // 지금 · 다음(11-27): 목록 공장 없이 바로 그림
    }

    /** 두 위젯 공통 겉모양: 머리(제목 · 'HH:MM에 받음' · 새로고침) + 목록(비면 안내 글). 줄 누름 틀은 각 위젯이 붙인다 */
    @Suppress("DEPRECATION") // setRemoteAdapter(Intent): 31 아래(minSdk 24)도 돌아야 해서 이것을 쓴다
    fun card(
        c: Context,
        widgetId: Int,
        layout: Int,
        title: String,
        kind: String,
        emptyText: Int,
        service: Class<*>,
        provider: Class<*>,
    ): RemoteViews {
        val v = RemoteViews(c.packageName, layout)
        v.setTextViewText(R.id.widget_title, title)
        val line = statusLine(c, kind)
        v.setTextViewText(R.id.widget_status, line)
        v.setViewVisibility(R.id.widget_status, if (line.isEmpty()) View.GONE else View.VISIBLE)
        // 비었을 때 본문: 못 받은 것을 '없어요'로 말하지 않게
        val status = WidgetStore.status(c, kind)
        val at = WidgetStore.savedAt(c, kind)
        val body = when {
            status == WidgetStore.LOGIN -> R.string.widget_login
            status == "" -> R.string.widget_loading // 처음 받기 전
            status == WidgetStore.OFFLINE && at == 0L -> R.string.widget_offline // 한 번도 못 받음
            // 일정은 받은 날 · 다음 날 것만 받아 둔다(fetch): 그 전에 받은 것이면 오늘 일정을 모른다
            status == WidgetStore.OFFLINE && kind == WidgetStore.EVENTS && at < kstMillis(kstDate(-1)) -> R.string.widget_offline
            else -> emptyText
        }
        v.setTextViewText(R.id.widget_empty, c.getString(body))

        val adapter = Intent(c, service).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
        adapter.data = Uri.parse(adapter.toUri(Intent.URI_INTENT_SCHEME)) // 위젯마다 다른 공장
        v.setRemoteAdapter(R.id.widget_list, adapter)
        v.setEmptyView(R.id.widget_list, R.id.widget_empty)

        v.setOnClickPendingIntent(R.id.widget_head, openApp(c))
        v.setOnClickPendingIntent(R.id.widget_empty, openApp(c)) // '앱을 열어 로그인해 주세요' 같은 안내 글을 눌러도 앱 열기
        val refresh = Intent(c, provider).setAction(ACTION_REFRESH)
        v.setOnClickPendingIntent(
            R.id.widget_refresh,
            PendingIntent.getBroadcast(c, 0, refresh, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
        )
        return v
    }

    fun openAppIntent(c: Context): Intent = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    private fun openApp(c: Context): PendingIntent =
        PendingIntent.getActivity(c, 0, openAppIntent(c), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** 못 받았을 때만 한 줄: 'HH:MM에 받음'(저장된 목록을 보여 주는 중, 오늘 받은 게 아니면 '11/21 23:10에 받음').
     *  한 번도 못 받았으면 본문이 말하니 비움 */
    private fun statusLine(c: Context, kind: String): String {
        if (WidgetStore.status(c, kind) != WidgetStore.OFFLINE) return ""
        val at = WidgetStore.savedAt(c, kind)
        if (at <= 0) return ""
        val time = if (at < kstMillis(kstDate())) "${kstMonthDay(at)} ${kstClock(at)}" else kstClock(at)
        return c.getString(R.string.widget_saved_at, time)
    }
}
