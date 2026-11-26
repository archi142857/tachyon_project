// 메신저에서 일정 찾기(11-26 사람 "카톡 같은 거 자동으로 켜놓으면 수집하게 못하나? 설정으로 켜거나 끌 수 있게 하고").
//
// 안드로이드 '알림 접근'을 사람이 켜면 시스템이 이 서비스에 모든 알림을 보여 준다. 여기서는:
//   1. Tachyon '내 설정'에서 켜 두었고(ChatStore.on) 고른 앱(카톡 · 문자 …)의 알림만 연다. 나머지 앱 알림은 열지 않고 바로 돌아간다.
//   2. 메시지 중 날짜·시각 말이나 마감 말이 있는 것만(ChatRead.keep) 폰 안에 담는다(ChatStore). 나머지는 버린다.
//   3. '찾으면 알림'을 켰으면 Tachyon 알림 하나(개수만, 메시지 글은 안 보임)를 띄운다(ChatNotice).
// 서버에는 보내지 않는다. 앱을 열면 화면(web/src/chatFind.js)이 담긴 글을 서버에 보내 일정 · 할 일 후보로 바꾼다.
// 못 읽는 것: 알림이 안 오는 메시지(알림 끈 방 · 보고 있는 방 · 내가 보낸 것), 카톡 '알림 표시'가 이름만이면 글이 없다.
package com.tachyonproject.app.chat

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class ChatCaptureService : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val s = sbn ?: return
        try {
            if (s.packageName == packageName || !ChatStore.on(this)) return
            val app = ChatStore.appOf(this, s.packageName) ?: return
            val n = s.notification ?: return
            if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0 || n.flags and Notification.FLAG_ONGOING_EVENT != 0) return
            val found = ChatRead.messages(n, s.postTime).filter { ChatRead.keep(it.text) }
            if (found.isEmpty()) return
            val added = ChatStore.add(this, found.map { ChatStore.item(app, s.packageName, it) })
            if (added > 0 && ChatStore.notify(this)) ChatNotice.show(this)
        } catch (e: Exception) {
            // 다른 앱 알림 모양이 이상해도 서비스가 죽지 않게(죽으면 시스템이 다시 붙일 때까지 아무것도 못 받는다)
        }
    }
}
