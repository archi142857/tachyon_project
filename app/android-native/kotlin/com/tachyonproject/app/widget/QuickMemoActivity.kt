// 위젯에서 바로 메모(11-28 사람 "위젯 폰에서 메모를 바로 적을 수 있는 거"): 앱을 열지 않고 작은 창에서 적고 보낸다.
// 다른 앱의 '공유'로 글을 보내도(ACTION_SEND text/plain) 같은 창이 그 글을 담고 뜬다.
//
// 1. 보내기 → POST /api/memo(화면 web/src/api.js sendMemo와 같은 길). 서버 AI가 일정 · 할 일 같으면 popup을 준다.
// 2. popup이 있으면 '일정에 넣을까요?' 한 번 더 묻는다 → 넣기 = POST /api/memo/<id>/save(고치지 않은 popup 그대로),
//    메모로만 = 할 일 팝업이면 /cancel(밤 정리가 다시 만들지 않게), 일정 팝업이면 그냥 둔다(화면과 같게).
// 3. 로그인 쿠키가 없으면 앱을 연다. 인터넷이 안 되면 창과 글을 그대로 두고 다시 누르게 한다.
package com.tachyonproject.app.widget

import android.app.Activity
import android.app.AlertDialog
import android.content.DialogInterface
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.text.InputType
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import com.tachyonproject.app.R
import org.json.JSONObject
import java.util.Calendar

class QuickMemoActivity : Activity() {
    private var moved = false // 첫 창을 닫고 두 번째 질문으로 넘어감(dismiss 알림은 나중에 오므로 되돌리지 않는다)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val box = EditText(this).apply {
            hint = getString(R.string.widget_memo_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            minLines = 2
            maxLines = 6
            setText(intent.getStringExtra(Intent.EXTRA_TEXT)?.take(1000) ?: "")
            setSelection(text.length)
        }
        val pad = (20 * resources.displayMetrics.density).toInt()
        val frame = FrameLayout(this).apply { setPadding(pad, pad / 2, pad, 0); addView(box) }
        val d = AlertDialog.Builder(this, dialogTheme())
            .setTitle(R.string.quick_memo_title)
            .setView(frame)
            .setPositiveButton(R.string.quick_memo_send, null) // 누름은 show 뒤에 따로(보내는 동안 창을 닫지 않게)
            .setNegativeButton(R.string.quick_memo_close, null)
            .setOnDismissListener { if (!moved) finish() }
            .create()
        d.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        d.show()
        box.requestFocus()
        val send = d.getButton(DialogInterface.BUTTON_POSITIVE)
        send.setOnClickListener {
            val text = box.text.toString().trim()
            if (text.isEmpty()) return@setOnClickListener
            send.isEnabled = false
            send.setText(R.string.quick_memo_sending)
            Thread {
                val result = runCatching { TachyonApi.post(this, "/api/memo", JSONObject().put("text", text)) }
                runOnUiThread {
                    result.onSuccess { r ->
                        moved = true
                        d.dismiss()
                        val popup = r.optJSONObject("popup")
                        val memoId = r.optJSONObject("memo")?.optLong("id") ?: 0L
                        if (popup != null && memoId > 0 && popup.optString("title").isNotEmpty()) ask(memoId, popup)
                        else done(R.string.quick_memo_saved)
                    }.onFailure { e ->
                        if (e is TachyonApi.NotLoggedIn) {
                            toast(R.string.widget_login)
                            startActivity(WidgetRefresh.openAppIntent(this))
                            finish()
                        } else {
                            toast(R.string.quick_memo_failed)
                            send.isEnabled = true
                            send.setText(R.string.quick_memo_send)
                        }
                    }
                }
            }.start()
        }
    }

    /** 서버 AI가 고른 일정 · 할 일을 넣을지 한 번 묻는다 */
    private fun ask(memoId: Long, popup: JSONObject) {
        val task = popup.optString("kind") == "task"
        val whenText = listOf(day(popup.optString("date")), popup.optString("time").takeIf { it.matches(Regex("\\d\\d:\\d\\d")) })
            .filterNotNull().joinToString(" ")
        val line = listOf(popup.optString("title"), whenText, popup.optString("place").takeIf { it.isNotEmpty() && it != "?" && it != "null" })
            .filterNotNull().filter { it.isNotEmpty() }.joinToString("\n")
        var answered = false
        AlertDialog.Builder(this, dialogTheme())
            .setTitle(if (task) R.string.quick_memo_ask_task else R.string.quick_memo_ask_event)
            .setMessage(line)
            .setPositiveButton(R.string.quick_memo_put) { _, _ ->
                answered = true
                call("/api/memo/$memoId/save", JSONObject(popup.toString()).put("suggested", popup), if (task) R.string.quick_memo_task_saved else R.string.quick_memo_event_saved)
            }
            .setNegativeButton(R.string.quick_memo_only) { _, _ ->
                answered = true
                if (task) call("/api/memo/$memoId/cancel", JSONObject().put("kind", "task"), R.string.quick_memo_saved)
                else done(R.string.quick_memo_saved)
            }
            .setOnDismissListener { if (!answered) done(R.string.quick_memo_saved) }
            .show()
    }

    private fun call(path: String, body: JSONObject, ok: Int) {
        Thread {
            val r = runCatching { TachyonApi.post(this, path, body) }
            runOnUiThread { done(if (r.isSuccess) ok else R.string.quick_memo_saved_only) }
        }.start()
    }

    private fun done(msg: Int) {
        toast(msg)
        WidgetRefresh.start(this) // 할 일 · 오늘 위젯도 새로
        finish()
    }

    private fun toast(msg: Int) = Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()

    private fun dialogTheme(): Int =
        if (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES) android.R.style.Theme_DeviceDefault_Dialog_Alert
        else android.R.style.Theme_DeviceDefault_Light_Dialog_Alert

    /** '2026-11-29' → '11월 29일(일)'. 모르는 날짜('?')면 null */
    private fun day(iso: String): String? {
        val m = Regex("(\\d{4})-(\\d\\d)-(\\d\\d)").matchEntire(iso) ?: return null
        val (y, mo, d) = m.destructured
        val cal = Calendar.getInstance(KST).apply { set(y.toInt(), mo.toInt() - 1, d.toInt()) }
        return "${mo.toInt()}월 ${d.toInt()}일(${"일월화수목금토"[cal.get(Calendar.DAY_OF_WEEK) - 1]})"
    }
}
