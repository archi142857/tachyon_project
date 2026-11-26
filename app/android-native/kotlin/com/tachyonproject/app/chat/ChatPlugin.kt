// 화면 → 메신저에서 일정 찾기 다리: window.Capacitor.Plugins.TachyonChat (web/src/chatFind.js, 내 설정 web/src/components/ChatFindRow.jsx).
//
//   status()                       → { granted, on, notify, apps, count, sdk }   granted = 안드로이드 '알림 접근'이 켜짐
//   set({ on?, apps?, notify? })   → 같은 모양. apps = ChatStore.APPS의 이름들(그 밖은 버림). on: false면 모은 것도 지운다
//   openAccess()                   → 폰 설정의 Tachyon 알림 접근 화면(안드로이드 11부터 바로 그 칸, 안 되면 목록)
//   openAppInfo()                  → 폰 설정의 Tachyon 앱 정보(오른쪽 위 ⋮ → '제한된 설정 허용', 안드로이드 13부터 파일로 깐 앱)
//   list()                         → { items: [{ id, app, room, group, text, at }] }   폰 안에 담긴 것(오래된 것부터)
//   remove({ ids })                → { count }   화면이 서버에 보내 후보로 바꾼 것을 뺀다. 0개가 되면 '찾으면 알림'도 지운다
//   clear()                        → 모두 지움(로그아웃 · 계정 지우기)
// 등록은 MainActivity.onCreate에서 super 전에 registerPlugin.
package com.tachyonproject.app.chat

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "TachyonChat")
class ChatPlugin : Plugin() {
    private fun service() = ComponentName(context, ChatCaptureService::class.java)

    private fun granted(): Boolean = NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    private fun state(): JSObject {
        val o = JSObject()
        o.put("granted", granted())
        o.put("on", ChatStore.on(context))
        o.put("notify", ChatStore.notify(context))
        o.put("apps", JSArray(ChatStore.apps(context).toList()))
        o.put("count", ChatStore.count(context))
        o.put("sdk", Build.VERSION.SDK_INT)
        return o
    }

    /** 알림 접근이 켜져 있는데 시스템이 서비스를 놓았으면(일부 폰의 배터리 정리) 다시 붙여 달라고 한다 */
    private fun rebind() {
        if (!granted() || !ChatStore.on(context)) return
        try {
            NotificationListenerService.requestRebind(service())
        } catch (e: Exception) {
            // 이미 붙어 있거나 막힌 폰 — 그대로 둔다
        }
    }

    @PluginMethod
    fun status(call: PluginCall) {
        rebind()
        call.resolve(state())
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val on = if (call.data.has("on")) call.getBoolean("on") else null
        val notify = if (call.data.has("notify")) call.getBoolean("notify") else null
        val apps = try {
            call.getArray("apps")?.toList<String>()
        } catch (e: Exception) {
            null
        }
        ChatStore.set(context, on, apps, notify)
        if (on == false || notify == false) ChatNotice.hide(context)
        rebind()
        call.resolve(state())
    }

    @PluginMethod
    fun openAccess(call: PluginCall) {
        val tries = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= 30) {
            tries += Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, service().flattenToString())
        }
        tries += Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        open(call, tries)
    }

    @PluginMethod
    fun openAppInfo(call: PluginCall) {
        open(call, listOf(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))))
    }

    private fun open(call: PluginCall, tries: List<Intent>) {
        for (i in tries) {
            try {
                activity.startActivity(i) // 앱 창에서 연다 → 뒤로 가면 Tachyon으로 돌아온다
                return call.resolve()
            } catch (e: Exception) {
                // 그 폰에 없는 화면이면 다음 것
            }
        }
        call.reject("폰 설정을 열지 못했어요. 설정 → 알림 → 기기 및 앱 알림(알림 접근)에서 Tachyon을 켜 주세요")
    }

    @PluginMethod
    fun list(call: PluginCall) {
        val o = JSObject()
        o.put("items", JSArray(ChatStore.list(context).toString()))
        call.resolve(o)
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val ids = try {
            call.getArray("ids")?.toList<String>()?.toSet()
        } catch (e: Exception) {
            null
        } ?: return call.reject("ids가 없어요")
        val left = ChatStore.remove(context, ids)
        if (left == 0) ChatNotice.hide(context)
        val o = JSObject()
        o.put("count", left)
        call.resolve(o)
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        ChatStore.clear(context)
        ChatNotice.hide(context)
        call.resolve()
    }
}
