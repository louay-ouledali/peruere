package app.pocket

import java.io.File
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.assertNotNull

/** The real core, started with Node, with a stand-in model. */
class Core : AutoCloseable {
    private val process = ProcessBuilder("node", "packages/android/dev/core.ts").redirectError(ProcessBuilder.Redirect.INHERIT).start()
    private val out = process.inputStream.bufferedReader(); private val into = process.outputStream.bufferedWriter()
    init { answer() }
    private fun answer(): JSONObject { while (true) { val l = out.readLine() ?: error("The core stopped."); if (l.startsWith("{")) return JSONObject(l).also { check(!it.has("error")) { it.getString("error") } } } }
    @Synchronized fun ask(what: String, vararg more: Pair<String, String>): JSONObject { into.write(JSONObject(mapOf("do" to what) + more).toString() + "\n"); into.flush(); return answer() }
    fun one(what: String, vararg more: Pair<String, String>): JSONObject = ask(what, *more).getJSONObject("result")
    /** The door and the code, as the scanned picture would give them. */
    fun code(): Pair<Door, String> = one("pair").run { Door(getString("host"), getInt("port"), getString("pin")) to getString("code").replace("-", "") }
    override fun close() { into.close(); if (!process.waitFor(10, TimeUnit.SECONDS)) process.destroyForcibly() }
}

fun ec(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
fun KeyPair.sign(text: String): String = Signature.getInstance("SHA256withECDSA").run { initSign(private); update(text.toByteArray()); sign().base64() }

/** Keys in memory, where a phone has its key store. */
class LooseKeys : Keys {
    var phone = ec(); var owner = ec()
    override fun make() { phone = ec(); owner = ec() }
    override fun phone() = phone.public.encoded.base64()
    override fun owner() = owner.public.encoded.base64()
    override fun sign(text: String) = phone.sign(text)
    override fun signAsOwner(text: String) = owner.sign(text)
    override fun drop() = make()
}

/** Listens, and lets a test wait for what comes. */
class Heard : Link.Listener {
    val states = LinkedBlockingQueue<Link.State>(); val frames = LinkedBlockingQueue<String>()
    override fun state(state: Link.State) { states += state }
    override fun frame(text: String) { frames += text }
    fun until(state: Link.State, seconds: Long = 15) { val end = System.nanoTime() + seconds * 1_000_000_000; while (true) { val s = states.poll(end - System.nanoTime(), TimeUnit.NANOSECONDS); assertNotNull("never $state", s); if (s == state) return } }
    fun answer(id: Int): JSONObject { val end = System.nanoTime() + 15_000_000_000; while (true) { val f = frames.poll(end - System.nanoTime(), TimeUnit.NANOSECONDS); assertNotNull("no answer $id", f); val o = JSONObject(f!!); if (o.optInt("id", -1) == id) return o } }
}
/** A phone that is in. */
class Phone(core: Core, val keys: LooseKeys = LooseKeys(), name: String = "Test phone") : AutoCloseable {
    val me: Paired; val heard = Heard(); val link = Link(keys::sign, first = 100); private var n = 0
    init {
        val (door, code) = core.code()
        me = Pairing(keys, pause = 50).pair(door, code, name) { number -> check(core.one("asking").getString("number") == number); core.ask("admit") }!!
        link.listen(heard); link.start(me); heard.until(Link.State.OPEN)
    }
    fun ask(method: String, params: JSONObject? = null, proof: JSONObject? = null): JSONObject { val id = ++n; link.send(JSONObject().put("id", id).put("method", method).put("params", params).put("proof", proof).toString()); return heard.answer(id) }
    fun number(): String = ask("pocket.number").getJSONObject("result").getString("number")
    fun yes(method: String, text: String, by: KeyPair = keys.owner): Yes = Yes(Signature.getInstance("SHA256withECDSA").apply { initSign(by.private) }, me.door.pin, method, text, Long.MAX_VALUE)
    fun proof(number: String, text: String, by: String): JSONObject = JSONObject().put("number", number).put("text", text).put("by", by)
    fun asOwner(method: String, text: String): JSONObject = number().let { ask(method, null, proof(it, text, yes(method, text).sign(it, 0))) }
    override fun close() = link.stop()
}
fun scratch(): File = File.createTempFile("vault", "").apply { delete(); mkdirs(); deleteOnExit() }
