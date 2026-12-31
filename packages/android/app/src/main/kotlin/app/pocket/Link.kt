package app.pocket

import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import org.json.JSONException
import org.json.JSONObject

/** The computer this phone belongs to, and the number it knows the phone by. */
data class Paired(val door: Door, val phone: String)

/** The one line to the computer. It shows who this phone is, comes back by itself, and lets everybody listen. */
class Link(private val sign: (String) -> String, private val way: (Door) -> Way = ::HomeWay, private val first: Long = 400) {
    enum class State { OFF, TRYING, OPEN, /** The computer doesn't know this phone any more. */ GONE, /** Another computer answers there. */ FOREIGN }
    interface Listener { fun state(state: State) {} fun frame(text: String) {} }

    private val run = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "link").apply { isDaemon = true } }
    private val listeners = CopyOnWriteArrayList<Listener>()
    @Volatile var state = State.OFF; private set
    /** Nobody looks at the screen, so it tries less often. */
    @Volatile var quiet = false
    private var me: Paired? = null
    private var line: Way.Line? = null
    /** Which attempt counts. What an older one still says is ignored. */
    private var turn = 0
    private var wait = first
    private var later: ScheduledFuture<*>? = null

    fun listen(l: Listener) { listeners += l }
    fun leave(l: Listener) { listeners -= l }

    fun start(p: Paired) = todo { if (me != p || state == State.OFF || state == State.GONE) { me = p; wait = first; go() } }
    /** A new line, for a page that starts anew. What belonged to the old one is gone with it. */
    fun renew() = todo { if (me != null) { wait = first; go() } }
    /** Tries now instead of later: the Wi-Fi is back, or somebody opened the app. */
    fun nudge() = todo { if (me != null && later != null) { wait = first; go() } }
    fun stop() = todo { me = null; drop(); say(State.OFF) }
    fun send(text: String) = todo { if (state == State.OPEN) line?.send(text) }

    private fun todo(what: () -> Unit) { try { run.execute(what) } catch (_: RejectedExecutionException) { /* The app is closing. */ } }
    private fun drop() { turn++; later?.cancel(false); later = null; line?.close(); line = null }
    private fun say(s: State) { if (state != s) { state = s; for (l in listeners) l.state(s) } }

    private fun go() {
        val p = me ?: return
        drop()
        val mine = turn
        if (state != State.FOREIGN) say(State.TRYING)
        line = way(p.door).line(object : Way.On {
            override fun text(text: String) = todo { if (mine == turn) got(p, text) }
            override fun closed(why: Way.Why) = todo { if (mine == turn) lost(why) }
        })
        run.schedule({ if (mine == turn && state != State.OPEN) lost(Way.Why.CUT) }, 15, TimeUnit.SECONDS)
    }
    private fun got(p: Paired, text: String) {
        if (state == State.OPEN) { for (l in listeners) l.frame(text); return }
        // Until the welcome only two things may come: a number to sign, and the welcome.
        val said = try { JSONObject(text) } catch (_: JSONException) { return lost(Way.Why.CUT) }
        if (said.has("welcome")) { wait = first; return say(State.OPEN) }
        val number = said.optString("number")
        if (!NUMBER.matches(number)) return lost(Way.Why.CUT)
        val by = try { sign(Words.line(p.door.pin, number)) } catch (_: Exception) { return lost(Way.Why.CUT) }
        line?.send(JSONObject().put("phone", p.phone).put("by", by).toString())
    }
    private fun lost(why: Way.Why) {
        drop()
        when (why) {
            Way.Why.UNKNOWN -> { me = null; return say(State.GONE) }
            Way.Why.FOREIGN -> { wait = 15_000; say(State.FOREIGN) }
            Way.Why.CUT -> say(State.TRYING)
        }
        later = run.schedule({ later = null; go() }, wait, TimeUnit.MILLISECONDS)
        wait = (wait * 2).coerceAtMost(if (quiet) 60_000 else 5_000)
    }

    companion object { val NUMBER = Regex("[A-Za-z0-9_-]{32}") }
}

/** How a phone gets in: it brings the code and shows that it holds both keys. Then somebody says yes at the computer. */
class Pairing(private val keys: Keys, private val way: (Door) -> Way = ::HomeWay, private val pause: Long = 1_000) {
    /** Gives the number to compare to `onNumber`. null: the computer said no, or nobody answered there. */
    fun pair(door: Door, code: String, name: String, onNumber: (String) -> Unit): Paired? {
        val to = way(door)
        keys.make()
        val phone = keys.phone(); val owner = keys.owner(); val text = Words.pair(door.pin, code, phone, owner)
        val shown = JSONObject().put("phone", phone).put("owner", owner).put("byPhone", keys.sign(text)).put("byOwner", keys.signAsOwner(text))
        val got = to.ask("/pair", JSONObject().put("code", code).put("name", name).put("keys", shown))
        val token = got.getString("token")
        onNumber(got.getString("number"))
        var missed = 0
        while (true) {
            val said = try { to.ask("/pair/wait", JSONObject().put("token", token)).also { missed = 0 } } catch (e: IOException) { if (++missed > 5) throw e else null }
            when (said?.optString("state")) { "in" -> return Paired(door, said.getString("phone")); "no" -> return null }
            Thread.sleep(pause)
        }
    }
}

/** The two keys of this phone. Only their public halves ever leave it. */
interface Keys {
    /** New ones. The old ones are gone. */
    fun make()
    fun phone(): String
    fun owner(): String
    fun sign(text: String): String
    /** Asks for the finger. Waits, so not on the screen's thread. */
    fun signAsOwner(text: String): String
    fun drop()
}
