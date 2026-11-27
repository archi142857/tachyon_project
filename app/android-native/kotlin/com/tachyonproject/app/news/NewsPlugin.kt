// 화면 → eTL 새 소식 폰 알림 다리: window.Capacitor.Plugins.TachyonNews (web/src/news.js, 내 설정 web/src/components/NewsRow.jsx).
//
//   start({ after })  → { on, scheduled }   켜기: after(화면이 받은 마지막 소식 번호)까지는 건너뛰고 30분쯤마다 확인(NewsJob)
//   stop()            → { on, scheduled }   끄기: 확인 일을 지운다
//   status()          → { on, scheduled, last }   켜져 있는데 일이 없으면(앱을 지웠다 깔아 옮긴 설정 등) 다시 넣는다
//   check()           → { shown }           지금 한 번 확인(시험 · '지금 확인')
// 어떤 종류를 알림으로 받을지는 서버(PUT /api/news/prefs)에 있다 — 서버가 주는 kinds만 띄운다.
// 등록은 MainActivity.onCreate에서 super 전에 registerPlugin.
package com.tachyonproject.app.news

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "TachyonNews")
class NewsPlugin : Plugin() {
    private fun state(): JSObject {
        val o = JSObject()
        o.put("on", NewsCheck.on(context))
        o.put("scheduled", NewsJob.scheduled(context))
        o.put("last", NewsCheck.last(context))
        return o
    }

    @PluginMethod
    fun start(call: PluginCall) {
        NewsCheck.turnOn(context, call.getInt("after") ?: 0)
        NewsJob.schedule(context)
        call.resolve(state())
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        NewsCheck.turnOff(context)
        NewsJob.cancel(context)
        call.resolve(state())
    }

    @PluginMethod
    fun status(call: PluginCall) {
        if (NewsCheck.on(context) && !NewsJob.scheduled(context)) NewsJob.schedule(context)
        call.resolve(state())
    }

    @PluginMethod
    fun check(call: PluginCall) {
        Thread {
            val shown = try {
                NewsCheck.run(context)
            } catch (e: Exception) {
                0
            }
            val o = JSObject()
            o.put("shown", shown)
            call.resolve(o)
        }.start()
    }
}
