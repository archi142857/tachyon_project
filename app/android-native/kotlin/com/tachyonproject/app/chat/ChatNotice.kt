// '찾으면 알림'(내 설정, 기본 끔 — 알림은 사람이 켠 것만, 11-16): 메신저에서 일정 같은 말을 담으면 Tachyon 알림 하나.
// 잠금 화면에도 보일 수 있어 메시지 글 · 방 이름은 넣지 않고 개수만. 누르면 앱이 열리고, 화면이 담긴 것을 후보로 바꿔 보인다.
// 화면이 후보로 다 가져가면(남은 0개) 지운다(ChatPlugin.remove · clear).
package com.tachyonproject.app.chat

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.tachyonproject.app.R

object ChatNotice {
    private const val CHANNEL = "tachyon_chat"
    private const val ID = 7301

    fun show(c: Context) {
        val nm = NotificationManagerCompat.from(c)
        if (!nm.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL, "메신저에서 찾은 일정", NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = "카톡이나 문자에서 일정 같은 말을 찾으면 알려 줘요. Tachyon 메뉴 → 알림에서 켜고 꺼요"
            (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(ch)
        }
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val count = ChatStore.count(c)
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tachyon)
            .setColor(0xFFFF5545.toInt())
            .setContentTitle("메신저에서 일정 같은 말을 찾았어요")
            .setContentText("${count}개 · 눌러서 Tachyon에 넣을지 골라요")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .build()
        try {
            nm.notify(ID, n)
        } catch (e: SecurityException) {
            // 안드로이드 13부터 알림 권한이 없으면 막힌다(위 areNotificationsEnabled가 먼저 거른다)
        }
    }

    fun hide(c: Context) {
        NotificationManagerCompat.from(c).cancel(ID)
    }
}
