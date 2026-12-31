package app.pocket

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder

/** Keeps the line open while the app is closed, so the phone can ring. Off until the user turns it on. Android wants a lasting notice for it. */
class LinkService : Service() {
    private val app get() = application as App
    private val ear = object : Link.Listener { override fun state(state: Link.State) = getSystemService(NotificationManager::class.java).notify(Notices.RUNNING, Notices.lasting(this@LinkService, state)) }

    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Started again by Android, it has a few seconds to show its notice, whatever comes after.
        startForeground(Notices.RUNNING, Notices.lasting(this, app.link.state), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        if (intent?.action == STOP || app.setting("ring") != "on" || app.paired() == null) {
            if (intent?.action == STOP) app.set("ring", null)
            stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY
        }
        if (!on) { on = true; app.link.listen(ear) }
        return START_STICKY
    }
    override fun onDestroy() { app.link.leave(ear); on = false; if (!app.shown) app.link.stop(); super.onDestroy() }

    companion object {
        const val STOP = "stop"
        @Volatile var on = false; private set
        /** Only while the app is on the screen: Android allows no start from behind. */
        fun start(c: Context) { c.startForegroundService(Intent(c, LinkService::class.java)) }
        fun stop(c: Context) { c.stopService(Intent(c, LinkService::class.java)) }
    }
}
