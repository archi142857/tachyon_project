// eTL 새 소식을 30분쯤마다 확인하는 안드로이드 일(JobScheduler, 새 라이브러리 없음). 인터넷이 있을 때만, 다시 켜도 이어진다(setPersisted).
// 일은 일꾼 스레드에서(NewsCheck.run) — 메인 스레드에서 서버를 부르지 않는다. 등록 · 지우기는 NewsPlugin(화면 내 설정)이.
package com.tachyonproject.app.news

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

class NewsJob : JobService() {
    override fun onStartJob(params: JobParameters?): Boolean {
        Thread {
            try {
                NewsCheck.run(applicationContext)
            } catch (e: Exception) {
                // 다음 차례에 다시
            } finally {
                jobFinished(params, false)
            }
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean = true // 끊겼으면 다음 차례에 다시

    companion object {
        private const val JOB_ID = 7401
        private const val EVERY_MS = 30L * 60 * 1000

        /** 등록(이미 있으면 바꿔 넣음). 켜진 뒤에도 폰을 다시 켜면 이어지게 — 그 권한이 없는 폰이면 다시 켤 때까지만 */
        fun schedule(c: Context): Boolean {
            val js = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
            fun info(persist: Boolean) = JobInfo.Builder(JOB_ID, ComponentName(c, NewsJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(EVERY_MS)
                .setPersisted(persist)
                .build()
            return try {
                js.schedule(info(true)) == JobScheduler.RESULT_SUCCESS
            } catch (e: Exception) {
                try {
                    js.schedule(info(false)) == JobScheduler.RESULT_SUCCESS
                } catch (e2: Exception) {
                    false
                }
            }
        }

        fun cancel(c: Context) {
            (c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(JOB_ID)
        }

        fun scheduled(c: Context): Boolean =
            (c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).allPendingJobs.any { it.id == JOB_ID }
    }
}
