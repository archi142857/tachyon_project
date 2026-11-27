// 빠른 메모 위젯(11-27 사람 B-27 '위젯 늘리기', 홈 화면 2×1): 누르면 앱을 열지 않고 작은 메모 창(QuickMemoActivity)이 뜬다(11-28).
// 받을 것이 없어 위젯 자체는 네트워크를 쓰지 않는다(그리기만). 보내기는 그 창이 한다.
package com.tachyonproject.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.tachyonproject.app.R

class MemoWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        draw(context, appWidgetManager, appWidgetIds)
    }

    companion object {
        fun draw(c: Context, m: AppWidgetManager, ids: IntArray) {
            val open = Intent(c, QuickMemoActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            val tap = PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            for (id in ids) {
                val v = RemoteViews(c.packageName, R.layout.widget_memo)
                v.setOnClickPendingIntent(R.id.widget_memo, tap)
                m.updateAppWidget(id, v)
            }
        }
    }
}
