package app.pocket

import androidx.webkit.JavaScriptReplyProxy
import java.io.File
import java.io.IOException
import java.security.InvalidKeyException
import java.security.UnrecoverableKeyException
import java.util.Base64
import java.util.UUID
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * What our own page may ask the phone for. Every request has a number and gets one answer. `say` is what the phone tells by itself.
 * The page never gets a key, a way to a file, or the address of anything outside. It asks, and the phone decides.
 */
class Bridge(private val on: MainActivity) : Link.Listener {
    private val app get() = on.app
    private var page: JavaScriptReplyProxy? = null
    /** Frames of a line that was there before this page belong to nobody. */
    @Volatile private var live = false
    private var yes: Pair<String, Yes>? = null
    private var shared = JSONObject(); private var session: String? = null
    private class Out(val file: File, val type: String, val bytes: Long)
    private val outs = HashMap<String, Out>()

    fun close() { app.link.leave(this); page = null; live = false }
    private fun post(o: JSONObject) { on.runOnUiThread { page?.postMessage(o.toString()) } }
    fun say(what: String, more: JSONObject = JSONObject()) = post(more.put("say", what))

    override fun state(state: Link.State) { live = state == Link.State.OPEN; say("state", JSONObject().put("state", state.name.lowercase())) }
    override fun frame(text: String) { if (live) say("frame", JSONObject().put("text", text)) }

    /** Files and words from another app. They wait here until a page takes them. */
    fun shared(files: List<Boxed>, text: String?, problem: String?) { shared = JSONObject().put("files", JSONArray(files.map { it.json() })).put("text", text).put("problem", problem); if (page != null) { say("shared", shared); shared = JSONObject() } }
    fun go(id: String) { if (page != null) say("go", JSONObject().put("session", id)) else session = id }

    fun hear(raw: String, reply: JavaScriptReplyProxy) {
        val q = try { JSONObject(raw) } catch (_: JSONException) { return }
        val id = q.optInt("id", -1)
        fun ok(result: Any? = null) = post(JSONObject().put("id", id).put("ok", true).put("result", result ?: JSONObject.NULL))
        fun no(e: Throwable) = post(JSONObject().put("id", id).put("ok", false).put("error", plain(e)))
        fun beside(run: () -> Any?) = on.beside { try { ok(run()) } catch (e: Exception) { no(e) } }
        /** In order, one after the other. */
        fun disk(run: () -> Any?) { if (!on.disk.isShutdown) on.disk.execute { try { ok(run()) } catch (e: Exception) { no(e) } } }
        try {
            when (q.getString("do")) {
                "hello" -> { live = false; on.awake(false); page = reply; app.link.leave(this); app.link.listen(this); yes = null; ok(hello()); app.link.renew() }
                "send" -> app.link.send(q.getString("text"))
                "renew" -> app.link.renew()
                "back" -> on.canGoBack(q.getBoolean("can"))
                "language" -> app.speak(q.getString("language"))
                "owner" -> owner(q.getString("method"), q.getString("text")).whenComplete { r, e -> if (e == null) ok(r) else no(e.cause ?: e) }
                "sign" -> yes.also { yes = null }.let { y -> check(y != null && y.first == q.getString("yes")) { "That took too long. Try again." }; ok(y!!.second.sign(q.getString("number"), System.nanoTime() / 1_000_000)) }
                "keep" -> disk { app.vault.put("page ${q.getString("name")}", if (q.isNull("value")) null else q.getString("value")); null }
                "kept" -> disk { app.vault.get("page ${q.getString("name")}") }
                "pick" -> beside { JSONArray(on.pick(q.getString("what")).map { it.json() }) }
                "boxed" -> disk { JSONArray(app.vault.boxed().map { it.json() }) }
                "unbox" -> disk { app.vault.drop(q.getString("file")); null }
                "sweep" -> disk { val keep = q.getJSONArray("keep"); app.vault.sweep((0 until keep.length()).map { keep.getString(it) }.toSet(), System.currentTimeMillis() - 3_600_000); null }
                "out" -> disk {
                    val key = UUID.randomUUID().toString(); val file = File(File(on.cacheDir, App.OUT), "$key/${safeName(q.getString("name"))}").apply { parentFile!!.mkdirs(); writeBytes(ByteArray(0)) }
                    val type = q.optString("type").takeIf { TYPE.matches(it) && !PROGRAM.containsMatchIn(it) } ?: "application/octet-stream"
                    outs[key] = Out(file, type, q.getLong("bytes")); key
                }
                "piece" -> disk { val o = outs[q.getString("out")] ?: throw IOException("This file is not here any more."); val b = Base64.getDecoder().decode(q.getString("data")); if (o.file.length() + b.size > minOf(o.bytes, MainActivity.MOST)) throw IOException("This file is longer than it said."); o.file.appendBytes(b); null }
                "hand" -> { val key = q.getString("out"); val to = q.getString("to"); beside { val o = wait { outs.remove(key) } ?: throw IOException("This file is not here any more."); if (o.file.length() != o.bytes) throw IOException("This file is not complete."); on.hand(o.file, if (to == "open" && o.file.name.endsWith(".apk", true)) "application/octet-stream" else o.type, to) } }
                "scan" -> beside {
                    val said = on.scanned() ?: return@beside null
                    val (door, code) = Door.read(said) ?: throw IOException("This is not the code of your computer.")
                    val was = app.paired()
                    // The same computer at a new address: its key is the same, so nothing has to be paired again.
                    if (was != null && was.door.pin == door.pin) { app.pairedWith(was.copy(door = door)); JSONObject().put("moved", true) }
                    else if (was != null) throw IOException("This is another computer than the one this phone belongs to. Unpair this phone first.")
                    else JSONObject().put("host", door.host).put("port", door.port).put("pin", door.pin).put("code", code)
                }
                "pair" -> beside {
                    check(app.paired() == null) { "This phone is paired already." }
                    check(on.isSecure()) { "Set a screen lock on this phone first. Risky things ask for your finger or that lock." }
                    if (!on.wait(on.near())) throw IOException(NEAR)
                    // Read again from the code itself, so the page can't pass on an address that no code has shown.
                    val (door, code) = Door.read("https://${q.getString("host")}:${q.getInt("port")}/#${q.getString("code")}.${q.getString("pin")}") ?: throw IOException("This is not the code of your computer.")
                    val p = Pairing(app.keys).pair(door, code, q.getString("name")) { say("number", JSONObject().put("number", it)) }
                    if (p == null) { app.keys.drop(); false } else { app.pairedWith(p); true }
                }
                "near" -> on.near().whenComplete { r, _ -> ok(r == true); if (r == true) app.link.nudge() }
                "forget" -> { app.forget(); ok() }
                "ring" -> ring(q.getBoolean("on")).whenComplete { r, e -> if (e == null) ok(r) else no(e.cause ?: e) }
                "lock" -> { val m = q.getInt("minutes"); require(m in setOf(0, 1, 5, 15, 60)); on.confirm(app.tongue.of("Change the lock of this app"), null).whenComplete { _, e -> if (e != null) no(e.cause ?: e) else { app.lock.minutes = m; app.set("lock", "$m"); on.runOnUiThread { on.hideInOverview() }; ok(m) } } }
                "browse" -> { on.browse(q.getString("url")); ok() }
                "awake" -> { on.awake(q.getBoolean("on")); ok() }
                "system" -> { on.systemPage(q.getString("page")); ok() }
                else -> throw IllegalArgumentException("Unknown request.")
            }
        } catch (e: Exception) { no(e) }
    }
    private fun <T> wait(run: () -> T): T = on.disk.submit(run).get()

    private fun hello(): JSONObject {
        val p = app.paired(); val waits = shared; val go = session
        shared = JSONObject(); session = null
        return JSONObject().put("paired", p != null).put("computer", p?.door?.host).put("state", app.link.state.name.lowercase()).put("ring", app.setting("ring") == "on").put("lock", app.lock.minutes)
            .put("device", android.os.Build.MODEL).put("version", on.packageManager.getPackageInfo(on.packageName, 0).versionName).put("shared", waits).put("session", go)
    }
    /** The finger for exactly this request. The words on the question come from the phone, not from the page. */
    private fun owner(method: String, text: String): java.util.concurrent.CompletableFuture<String> {
        val p = app.paired() ?: throw IOException("This phone is not paired.")
        val ready = app.keys.ownerReady()
        return on.confirm(Asking.words(method, app.tongue::of), ready).thenApply { s -> val id = UUID.randomUUID().toString(); yes = id to Yes(s!!, p.door.pin, method, text, System.nanoTime() / 1_000_000 + 30_000); id }
    }
    private fun ring(want: Boolean): java.util.concurrent.CompletableFuture<Boolean> {
        if (!want) { app.set("ring", null); LinkService.stop(on); return java.util.concurrent.CompletableFuture.completedFuture(false) }
        return on.mayRing().thenApply { may -> if (!may) throw IllegalStateException("Android doesn’t let this app show notices. Allow them in its settings."); app.set("ring", "on"); LinkService.start(on); true }
    }

    companion object {
        const val NEAR = "Android doesn’t let this app reach devices in your Wi-Fi. Allow “Nearby devices” in its settings."
        private val TYPE = Regex("[a-z0-9.+-]{1,60}/[a-z0-9.+-]{1,100}"); private val PROGRAM = Regex("android\\.package-archive|dex|x-sh")
        /** What went wrong, in words for a person. */
        fun plain(e: Throwable): String = when (e) {
            is UnrecoverableKeyException, is InvalidKeyException -> "The screen lock of this phone changed, so its key no longer works. Unpair this phone and pair it again."
            is SecurityException -> "Android doesn’t allow this."
            else -> e.message?.takeIf { it.isNotBlank() } ?: "That didn’t work."
        }
    }
}
