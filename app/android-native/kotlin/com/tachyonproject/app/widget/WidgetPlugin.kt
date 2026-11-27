// 화면(웹) → 위젯 다리. 화면이 할 일·일정을 바꾼 뒤 window.Capacitor.Plugins.TachyonWidget.refresh()를 부른다(web/src/native.js).
//
// refresh: 쿠키를 디스크에 쓰고(앱이 꺼져도 위젯이 로그인 쿠키를 읽게) → 두 위젯을 백그라운드로 새로 받기 → 바로 resolve.
// download(11-19 강의자료 과목 폴더 저장, web/src/saveFiles.js): { api: '/api/etl/files/12', to: 'Tachyon 강의자료/<과목>/<파일>' }
//   → 안드로이드 내려받기 관리자가 로그인 쿠키를 붙여 Tachyon 서버에서 받아 Download/<to>에 넣는다(진행은 알림, 파일 앱에서 과목 폴더로 보임).
//   주소는 앱의 서버(TachyonApi.base)에만 — 화면이 다른 곳을 주어도 쿠키가 밖으로 나가지 않게.
// keyboard(11-27 빠른 메모 위젯): 화면이 메모 칸에 초점을 준 뒤 부르면 글자판을 띄운다(웹뷰는 손 누름 없이 준 초점에는 글자판을 안 띄워서).
// 등록은 MainActivity.onCreate에서 super 전에 registerPlugin.
package com.tachyonproject.app.widget

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "TachyonWidget")
class WidgetPlugin : Plugin() {
    @PluginMethod
    fun refresh(call: PluginCall) {
        CookieManager.getInstance().flush()
        WidgetRefresh.start(context)
        call.resolve()
    }

    @PluginMethod
    fun keyboard(call: PluginCall) {
        activity.runOnUiThread {
            val web = bridge.webView
            web.requestFocus()
            (context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(web, InputMethodManager.SHOW_IMPLICIT)
            call.resolve()
        }
    }

    @PluginMethod
    fun download(call: PluginCall) {
        val api = call.getString("api")
        val to = call.getString("to")
        if (api == null || !api.startsWith("/api/") || to.isNullOrBlank() || to.contains("..")) return call.reject("api · to가 틀렸어요")
        val url = TachyonApi.base(context) + api
        val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val id = try {
            val req = DownloadManager.Request(Uri.parse(url))
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                .setTitle(to.substringAfterLast('/'))
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, to)
            dm.enqueue(req)
        } catch (e: Exception) {
            // 안드로이드 9 이하(공용 Download에 쓸 권한이 없음) · 내려받기 관리자가 꺼진 폰. 던지면 앱이 통째로 꺼진다
            return call.reject("저장하지 못했어요. 잠시 후 다시 시도해 주세요")
        }
        Thread { waitStart(dm, id, call) }.start()
    }

    /**
     * 서버가 파일을 보내기 시작할 때까지만 본다. 줄에 넣자마자 resolve하면 서버가 거절한 자료(eTL 연결 풀림 · 잠긴 자료 —
     * 내려받기 관리자에서 바로 실패)도 화면이 '받음'으로 기억해 다시 받지 않는다(web/src/saveFiles.js).
     * 받기 시작했거나 내려받기 관리자가 다시 시도하기로 했으면 resolve(나머지 진행은 알림에). 오래 기다리면 전처럼 맡긴다:
     * 줄에서 시작을 못 하면(인터넷 없음) 3초, 서버가 eTL 첫 답을 기다리면 70초(서버 제한 60초, worker/9_etl.js).
     */
    private fun waitStart(dm: DownloadManager, id: Long, call: PluginCall) {
        val begin = System.currentTimeMillis()
        while (true) {
            var status = 0 // 0 = 목록에 없음(알림에서 취소)
            var bytes = 0L
            try {
                dm.query(DownloadManager.Query().setFilterById(id))?.use {
                    if (it.moveToFirst()) {
                        status = it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                        bytes = it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    }
                }
            } catch (e: Exception) {
                return call.resolve() // 상태를 못 읽으면 전처럼 맡긴다
            }
            val waited = System.currentTimeMillis() - begin
            when {
                status == 0 || status == DownloadManager.STATUS_FAILED -> return call.reject("내려받지 못했어요. 잠시 후 다시 시도해 주세요")
                status == DownloadManager.STATUS_SUCCESSFUL || status == DownloadManager.STATUS_PAUSED || bytes > 0 -> return call.resolve()
                waited > 70_000 || (status == DownloadManager.STATUS_PENDING && waited > 3_000) -> return call.resolve()
            }
            Thread.sleep(300)
        }
    }
}
