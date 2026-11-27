// 빠른 메모 위젯(11-27 사람 B-27 '위젯 늘리기', 홈 화면 2×1): 누르면 Tachyon이 열리고 메모 칸에 바로 글자판이 뜬다.
// tachyon://memo 주소로 앱을 연다 → 화면(web/src/native.js listenAppLogin · Dashboard)이 메모 칸에 초점 + TachyonWidget.keyboard().
// 받을 것이 없어 네트워크를 쓰지 않는다(그리기만).
package com.tachyonproject.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import com.tachyonproject.app.R

class MemoWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        draw(context, appWidgetManager, appWidgetIds)
    }

    companion object {
        const val MEMO_URL = "tachyon://memo"

        fun draw(c: Context, m: AppWidgetManager, ids: IntArray) {
            val open = Intent(Intent.ACTION_VIEW, Uri.parse(MEMO_URL)).setPackage(c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val tap = PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            for (id in ids) {
                val v = RemoteViews(c.packageName, R.layout.widget_memo)
                v.setOnClickPendingIntent(R.id.widget_memo, tap)
                m.updateAppWidget(id, v)
            }
        }
    }
}
