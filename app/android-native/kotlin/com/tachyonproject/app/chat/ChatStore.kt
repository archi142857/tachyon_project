// 메신저에서 일정 찾기(11-26): 켜기 · 고른 앱 · 알림 여부와, 모은 메시지(폰 안에만 · 최대 MAX개 · DAYS일).
// 서비스(ChatCaptureService)가 넣고, 플러그인(ChatPlugin, 화면 web/src/chatFind.js)이 읽고 지운다. 같은 프로세스라 synchronized 하나로 줄 세운다.
// 서버에는 아무것도 보내지 않는다. 화면이 앱을 열 때 글과 받은 시각만 서버(worker/16_chat.js)에 보내 후보를 받는다.
package com.tachyonproject.app.chat

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

object ChatStore {
    const val MAX = 50
    private const val DAYS = 7
    private const val SEEN_MAX = 400
    private const val PREFS = "tachyon_chat"
    private const val DAY_MS = 24L * 60 * 60 * 1000

    /** 고를 수 있는 앱: 화면이 보내는 이름 → 패키지. 여기 없는 앱의 알림은 읽지 않는다(화면이 아무 앱이나 고르지 못하게) */
    val APPS: Map<String, List<String>> = linkedMapOf(
        "kakao" to listOf("com.kakao.talk"),
        "sms" to listOf("com.samsung.android.messaging", "com.google.android.apps.messaging", "com.android.mms"),
        "everytime" to listOf("com.everytime.v2"),
        "slack" to listOf("com.Slack"),
        "discord" to listOf("com.discord"),
        "teams" to listOf("com.microsoft.teams"),
        "telegram" to listOf("org.telegram.messenger"),
        "line" to listOf("jp.naver.line.android"),
        "instagram" to listOf("com.instagram.android"),
    )
    val DEFAULT_APPS = setOf("kakao", "sms")

    class Item(val id: String, val app: String, val room: String?, val group: Boolean, val text: String, val at: Long)

    private fun prefs(c: Context): SharedPreferences = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun on(c: Context): Boolean = prefs(c).getBoolean("on", false)

    fun notify(c: Context): Boolean = prefs(c).getBoolean("notify", false)

    fun apps(c: Context): Set<String> = prefs(c).getStringSet("apps", null)?.filter { it in APPS }?.toSet() ?: DEFAULT_APPS

    /** 패키지 → 고른 앱 이름. 고르지 않은 앱이면 null */
    fun appOf(c: Context, pkg: String): String? = apps(c).firstOrNull { APPS[it]?.contains(pkg) == true }

    /** null인 칸은 그대로 둔다. 끄면 모은 것과 본 표시도 지운다 */
    @Synchronized
    fun set(c: Context, on: Boolean?, apps: Collection<String>?, notify: Boolean?) {
        val e = prefs(c).edit()
        if (on != null) e.putBoolean("on", on)
        if (apps != null) e.putStringSet("apps", apps.filter { it in APPS }.toSet())
        if (notify != null) e.putBoolean("notify", notify)
        if (on == false) {
            e.remove("queue")
            e.remove("seen")
        }
        e.apply()
    }

    /** 메시지 하나 → 담을 칸. exact = 메시지마다 받은 시각이 있음(대화 모양 알림). 없으면 같은 글을 10분 안에서 하나로 본다 */
    fun item(app: String, pkg: String, m: ChatRead.Msg): Item {
        val at = if (m.exact) m.at else m.at / 600_000 * 600_000
        return Item(hash("$pkg\u0000${m.room}\u0000$at\u0000${m.text}"), app, m.room, m.group, m.text.take(1000), m.at)
    }

    /** 처음 보는 것만 넣는다 → 새로 넣은 수 */
    @Synchronized
    fun add(c: Context, items: List<Item>): Int {
        val p = prefs(c)
        val seen = readArray(p, "seen")
        val known = HashSet<String>()
        for (k in 0 until seen.length()) known.add(seen.optString(k))
        val queue = pruned(readArray(p, "queue"))
        var added = 0
        for (it in items) {
            if (!known.add(it.id)) continue
            seen.put(it.id)
            queue.put(JSONObject().put("id", it.id).put("app", it.app).put("room", it.room ?: JSONObject.NULL).put("group", it.group).put("text", it.text).put("at", it.at))
            added++
        }
        if (added == 0) return 0
        p.edit().putString("queue", tail(queue, MAX).toString()).putString("seen", tail(seen, SEEN_MAX).toString()).apply()
        return added
    }

    @Synchronized
    fun list(c: Context): JSONArray = pruned(readArray(prefs(c), "queue"))

    @Synchronized
    fun count(c: Context): Int = list(c).length()

    /** ids를 빼고 남은 수. 본 표시(seen)는 남겨서 같은 메시지를 다시 담지 않는다 */
    @Synchronized
    fun remove(c: Context, ids: Set<String>): Int {
        val p = prefs(c)
        val queue = pruned(readArray(p, "queue"))
        val keep = JSONArray()
        for (k in 0 until queue.length()) {
            val o = queue.optJSONObject(k) ?: continue
            if (o.optString("id") !in ids) keep.put(o)
        }
        p.edit().putString("queue", keep.toString()).apply()
        return keep.length()
    }

    @Synchronized
    fun clear(c: Context) {
        prefs(c).edit().remove("queue").remove("seen").apply()
    }

    private fun readArray(p: SharedPreferences, key: String): JSONArray = try {
        JSONArray(p.getString(key, null) ?: "[]")
    } catch (e: Exception) {
        JSONArray()
    }

    /** DAYS일보다 오래된 것은 뺀다 */
    private fun pruned(queue: JSONArray): JSONArray {
        val from = System.currentTimeMillis() - DAYS * DAY_MS
        val out = JSONArray()
        for (k in 0 until queue.length()) {
            val o = queue.optJSONObject(k) ?: continue
            if (o.optLong("at") >= from) out.put(o)
        }
        return out
    }

    /** 뒤에서 n개(오래된 것을 버린다) */
    private fun tail(a: JSONArray, n: Int): JSONArray {
        if (a.length() <= n) return a
        val out = JSONArray()
        for (k in a.length() - n until a.length()) out.put(a.get(k))
        return out
    }

    private fun hash(s: String): String =
        MessageDigest.getInstance("SHA-1").digest(s.toByteArray(Charsets.UTF_8)).take(10).joinToString("") { "%02x".format(it) }
}
