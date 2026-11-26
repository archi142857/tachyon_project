// 메신저 알림 한 개 → 메시지들(방 이름 · 단톡 여부 · 글 · 받은 시각). 그리고 폰 안에서 먼저 거르는 말(keep).
//
// 카톡(2026-05부터) · 삼성/구글 메시지 · 슬랙 등은 안드로이드 표준 대화 알림(MessagingStyle)이라 메시지마다 글과 받은 시각이 있다.
// 그렇지 않은 알림은 제목(보낸 사람) · 부제(단톡방 이름) · 본문(긴 글이 있으면 그것)으로 읽는다.
// 방 이름 · 보낸 사람 이름은 폰 안에서 화면에만 보인다(서버로 보내지 않음, web/src/chatFind.js).
package com.tachyonproject.app.chat

import android.app.Notification
import androidx.core.app.NotificationCompat

object ChatRead {
    class Msg(val room: String?, val group: Boolean, val text: String, val at: Long, val exact: Boolean)

    // 날짜·시각 말(worker/3_memo_popup.js findWhen이 읽는 말의 대강). 넓게 잡고, 정말 일정인지는 서버(규칙 + AI)가 가린다
    private val WHEN = Regex(
        "오늘|내일|낼|모레|글피|이번\\s*주|다음\\s*주|담주|다다음\\s*주|주말|다음\\s*달|담달|이따" +
            "|[월화수목금토일]\\s*(?:요일|욜)" +
            "|\\d{1,2}\\s*월\\s*\\d{1,2}|(?<![\\d.])\\d{1,2}\\s*[/.]\\s*\\d{1,2}(?![\\d.])|(?<![\\d.])\\d{1,2}\\s*일" +
            "|\\d{1,2}\\s*시(?!간)|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)\\s*시(?!간)|\\d{1,2}:\\d{2}" +
            "|오전|오후|아침|점심|저녁|새벽|정오|자정|\\d+\\s*(?:분|시간)\\s*(?:뒤|후)" +
            "|tomorrow|tonight|\\d{1,2}\\s*(?:am|pm)\\b",
        RegexOption.IGNORE_CASE,
    )

    // 마감 말
    private val DUE = Regex("마감|제출|기한|데드라인|deadline|\\bdue\\b", RegexOption.IGNORE_CASE)

    // 사진 · 이모티콘 같은 자리 글(카톡 '사진을 보냈습니다.')
    private val FILLER = Regex("^(?:사진|동영상|이모티콘|파일|음성메시지|사진 \\d+장)(?:을|를)?\\s*(?:보냈습니다\\.?)?$")

    /** 담을 메시지: 날짜·시각 말이나 마감 말이 있는 것만. 나머지는 바로 버린다(폰에도 남기지 않음) */
    fun keep(text: String): Boolean {
        val t = text.trim()
        if (t.length < 4 || FILLER.matches(t)) return false
        return WHEN.containsMatchIn(t) || DUE.containsMatchIn(t)
    }

    fun messages(n: Notification, posted: Long): List<Msg> {
        val extras = n.extras ?: return emptyList()
        fun text(key: String) = extras.getCharSequence(key)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        val title = text(Notification.EXTRA_TITLE)
        val sub = text(Notification.EXTRA_SUB_TEXT)
        val summary = text(Notification.EXTRA_SUMMARY_TEXT)

        val style = try {
            NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)
        } catch (e: Exception) {
            null
        }
        if (style != null && style.messages.isNotEmpty()) {
            val room = style.conversationTitle?.toString()?.trim()?.takeIf { it.isNotEmpty() } ?: sub ?: summary ?: title
            val group = style.isGroupConversation
            return style.messages.mapNotNull { m ->
                val body = m.text?.toString()?.trim().orEmpty()
                if (body.isEmpty()) null else Msg(room, group, body, if (m.timestamp > 0) m.timestamp else posted, m.timestamp > 0)
            }
        }

        val room = sub ?: summary ?: title
        val group = sub != null || summary != null
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
        if (lines != null && lines.isNotEmpty()) {
            // 여러 줄 알림('보낸 사람: 글')은 앞의 이름을 뗀다 — 서버로 갈 글에 이름이 섞이지 않게
            return lines.mapNotNull { l ->
                val body = l?.toString()?.trim()?.replaceFirst(NAME_PREFIX, "")?.trim().orEmpty()
                if (body.isEmpty()) null else Msg(room, group, body, posted, false)
            }
        }
        val body = text(Notification.EXTRA_BIG_TEXT) ?: text(Notification.EXTRA_TEXT) ?: return emptyList()
        return listOf(Msg(room, group, body, posted, false))
    }

    private val NAME_PREFIX = Regex("^[^:\\d]{1,20}:\\s")
}
