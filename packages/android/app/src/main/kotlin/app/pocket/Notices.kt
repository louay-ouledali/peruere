package app.pocket

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONException
import org.json.JSONObject

/** What the phone rings for: a question, a finished answer, an error, a reminder. It names the chat, never what was said in it. A reminder says its words, but not on a locked screen. */
object Notices {
    const val RUNNING = 1
    private fun Context.say(id: Int): String = (applicationContext as App).say(id)
    private const val NEWS = "news"; private const val QUESTION = "question"; private const val LASTING = "lasting"

    fun prepare(c: Context) = c.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(
        NotificationChannel(QUESTION, c.say(R.string.channel_question), NotificationManager.IMPORTANCE_HIGH),
        NotificationChannel(NEWS, c.say(R.string.channel_news), NotificationManager.IMPORTANCE_DEFAULT),
        NotificationChannel(LASTING, c.say(R.string.channel_lasting), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
    ))
    fun clear(c: Context) = c.getSystemService(NotificationManager::class.java).cancelAll()

    private fun open(c: Context, session: String?): PendingIntent = PendingIntent.getActivity(c, session?.hashCode() ?: 0, Intent(c, MainActivity::class.java).setAction(Intent.ACTION_VIEW).putExtra(MainActivity.SESSION, session).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun lasting(c: Context, state: Link.State): Notification = Notification.Builder(c, LASTING).setSmallIcon(R.drawable.mark).setOngoing(true).setShowWhen(false)
        .setContentTitle(c.say(if (state == Link.State.OPEN) R.string.lasting_open else R.string.lasting_away)).setContentIntent(open(c, null))
        .addAction(Notification.Action.Builder(null, c.say(R.string.lasting_stop), PendingIntent.getService(c, 1, Intent(c, LinkService::class.java).setAction(LinkService.STOP), PendingIntent.FLAG_IMMUTABLE)).build()).build()

    fun ring(c: Context, n: News) {
        val text = c.say(when (n.what) { News.What.QUESTION -> R.string.news_question; News.What.DONE -> R.string.news_done; News.What.FAILED -> R.string.news_failed; News.What.REMINDER -> R.string.news_reminder })
        val by = Notification.Builder(c, if (n.what == News.What.QUESTION) QUESTION else NEWS).setSmallIcon(R.drawable.mark).setAutoCancel(true)
        val plain = by.setContentTitle(text).build()
        // On a locked screen only that something is there, not which chat.
        // A reminder's words stand where else the name of the chat does.
        val full = by.setContentTitle(if (n.what == News.What.REMINDER) text else n.title).setContentText(if (n.what == News.What.REMINDER) n.title else text).setContentIntent(open(c, n.session.ifEmpty { null })).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(plain).build()
        c.getSystemService(NotificationManager::class.java).notify(n.tag, 2, full)
    }
    fun quiet(c: Context, session: String) = c.getSystemService(NotificationManager::class.java).cancel(session, 2)

    /** Listens on the line while nobody looks. */
    class Ear(private val app: App) : Link.Listener {
        private val reader = NewsReader()
        override fun state(state: Link.State) { if (state == Link.State.OPEN) app.link.send(NewsReader.ASK) }
        override fun frame(text: String) {
            val got = reader.read(text)
            for (s in reader.settled()) quiet(app, s)
            if (got != null && LinkService.on && !app.shown) ring(app, got)
        }
    }
}

/** `tag` is what a later notice replaces: one for each chat, and one for each reminder, so an answered question takes none of them away. */
data class News(val what: What, val session: String, val title: String, val tag: String = session) { enum class What { QUESTION, DONE, FAILED, REMINDER } }

/** Finds in what the computer says the few things worth ringing for. */
class NewsReader {
    private val titles = HashMap<String, String>()
    private val asked = HashSet<String>(); private val settled = HashSet<String>()

    fun read(frame: String): News? {
        // Most frames are words of an answer. Only few kinds matter here, and the beginning tells.
        if (!(frame.startsWith("{\"topic\":\"event\"") || frame.startsWith("{\"topic\":\"sessions\"") || frame.startsWith("{\"topic\":\"schedule.news\"") || frame.startsWith("{\"id\":$MINE,"))) return null
        try {
            val f = JSONObject(frame)
            val list = f.optJSONArray("data") ?: f.optJSONArray("result")
            if (list != null) { for (i in 0 until list.length()) list.getJSONObject(i).let { s -> val id = s.getString("id"); titles[id] = s.optString("title"); if (s.optString("state") != "needs-you" && asked.remove(id)) settled += id }; return null }
            val e = f.optJSONObject("data") ?: return null
            if (f.optString("topic") == "schedule.news") {
                val says = e.optString("says"); if (says.isEmpty()) return null
                return News(News.What.REMINDER, e.optJSONObject("run")?.optString("sessionId") ?: "", says, "reminder:${e.optString("id")}")
            }
            val session = e.optString("sessionId")
            if (e.optString("type") == "tool.answered") { if (asked.remove(session)) settled += session; return null }
            val what = when (e.optString("type")) { "tool.asked" -> if (e.optBoolean("needsYou")) News.What.QUESTION else null; "answer.done" -> News.What.DONE; "answer.failed" -> News.What.FAILED; else -> null } ?: return null
            if (what == News.What.QUESTION) asked += session
            return News(what, session, titles[session]?.ifEmpty { null } ?: "Chat")
        } catch (_: JSONException) { return null }
    }
    /** Sessions whose question was answered somewhere else in the meantime. */
    fun settled(): Set<String> = settled.toSet().also { settled.clear() }

    companion object { /** Never used by the page, which counts up from 1. */ const val MINE = -7; const val ASK = "{\"id\":$MINE,\"method\":\"sessions.list\"}" }
}
