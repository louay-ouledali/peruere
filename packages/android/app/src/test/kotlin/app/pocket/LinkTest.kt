package app.pocket

import java.io.IOException
import org.json.JSONObject
import org.junit.AfterClass
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The phone's side of the line, against the real core. */
class LinkTest {
    companion object { private val core = Core(); @JvmStatic @AfterClass fun end() = core.close() }

    @Test fun `gets in with the code and a yes, and hears its chats`() = Phone(core).use { p ->
        assertTrue(p.ask("sessions.list").getBoolean("ok"))
        val chat = p.ask("sessions.create", JSONObject().put("kind", "chat")).getJSONObject("result").getString("id")
        assertTrue(p.ask("pocket.send", JSONObject().put("id", "0123456789abcdef").put("sessionId", chat).put("text", "hello")).getBoolean("ok"))
        val end = System.nanoTime() + 20_000_000_000; var done = false
        while (!done && System.nanoTime() < end) done = p.heard.frames.poll(1, java.util.concurrent.TimeUnit.SECONDS)?.contains("answer.done") == true
        assertTrue("no answer came", done)
    }
    @Test fun `stays out after a no`() { val (door, code) = core.code(); assertNull(Pairing(LooseKeys(), pause = 50).pair(door, code, "x") { core.ask("admit", "yes" to "no") }) }
    @Test fun `says in the computer's words why a code is wrong`() { val (door, _) = core.code(); assertTrue(assertThrows(IOException::class.java) { Pairing(LooseKeys()).pair(door, "AAAAAAAA", "x") {} }.message!!.contains("not right")) }

    @Test fun `sends nothing to a computer with another key`() {
        val (door, code) = core.code(); val other = door.copy(pin = door.pin.reversed()); var number = false
        assertEquals(HomeWay.FOREIGN, assertThrows(IOException::class.java) { Pairing(LooseKeys()).pair(other, code, "x") { number = true } }.message); assertFalse(number)
        // The code still works, so it never arrived there.
        Pairing(LooseKeys(), pause = 50).pair(door, code, "x") { core.ask("admit") }!!
        var signed = false; val heard = Heard(); val link = Link({ signed = true; "" })
        link.listen(heard); link.start(Paired(other, "x")); heard.until(Link.State.FOREIGN); assertFalse(signed); link.stop()
    }
    @Test fun `is gone when the computer removes it, and doesn't come back`() = Phone(core).use { p ->
        core.ask("remove", "id" to p.me.phone); p.heard.until(Link.State.GONE)
        val again = Heard(); val link = Link(p.keys::sign); link.listen(again); link.start(p.me); again.until(Link.State.GONE); link.stop()
    }
    @Test fun `a borrowed number of another phone opens nothing`() = Phone(core).use { p -> val heard = Heard(); val link = Link(LooseKeys()::sign); link.listen(heard); link.start(p.me); heard.until(Link.State.GONE); link.stop() }

    @Test fun `does risky things only with the owner's yes to exactly this request`() = Phone(core).use { p ->
        val chat = { p.ask("sessions.create", JSONObject().put("kind", "chat")).getJSONObject("result").getString("id") }
        val a = chat(); val b = chat(); val text = JSONObject().put("id", a).toString(); val other = JSONObject().put("id", b).toString(); val m = "sessions.delete"
        assertEquals("owner", p.ask(m, JSONObject(text)).getString("needs"))
        // Changed words, another request, the wrong key, and the phone's own key.
        for ((method, said, yes) in listOf(Triple(m, other, p.yes(m, text)), Triple(m, text, p.yes("settings.set", text)), Triple(m, text, p.yes(m, text, ec())), Triple(m, text, p.yes(m, text, p.keys.phone)))) { val n = p.number(); assertFalse(p.ask(method, null, p.proof(n, said, yes.sign(n, 0))).getBoolean("ok")) }
        val n = p.number(); val good = p.proof(n, text, p.yes(m, text).sign(n, 0))
        assertTrue(p.ask(m, null, good).getBoolean("ok")); 
        // The same yes again is the fifth wrong one, and the computer cuts the line.
        p.link.send(JSONObject().put("id", 999).put("method", m).put("proof", good).toString()); p.heard.until(Link.State.TRYING); p.heard.until(Link.State.OPEN)
        assertTrue(core.ask("sessions").toString().contains(b)); assertFalse(core.ask("sessions").toString().contains(a))
    }
    @Test fun `a yes works once, not too late, and only for a real number`() {
        val yes = { until: Long -> Yes(java.security.Signature.getInstance("SHA256withECDSA").apply { initSign(ec().private) }, "p", "m", "{}", until) }; val n = "a".repeat(32)
        yes(10).run { sign(n, 5); assertThrows(IllegalStateException::class.java) { sign(n, 5) } }
        assertThrows(IllegalStateException::class.java) { yes(10).sign(n, 10) }
        for (bad in listOf("", "short", "a".repeat(31) + "\n", "a\nsettings.set\n{}")) assertThrows(IllegalArgumentException::class.java) { yes(10).sign(bad, 5) }
    }
    @Test fun `a new line ends what belonged to the old one`() = Phone(core).use { p -> p.link.renew(); p.heard.until(Link.State.TRYING); p.heard.until(Link.State.OPEN); assertTrue(p.ask("app.info").getBoolean("ok")) }

    @Test fun `rings for a question and a finished answer, and names only the chat`() = Phone(core).use { p ->
        val reader = NewsReader(); val id = core.one("code").getString("id"); p.link.send(NewsReader.ASK)
        // A model that has not passed the test for accounts looks at its call once more, so the second one asks.
        core.ask("say", "id" to id, "text" to "Secret words do [[[\"run_command\",{\"command\":\"npm publish\"}]],[[\"run_command\",{\"command\":\"npm publish\"}]],\"Fine.\"]")
        val got = ArrayList<News>(); val end = System.nanoTime() + 20_000_000_000
        while (got.isEmpty() && System.nanoTime() < end) p.heard.frames.poll(1, java.util.concurrent.TimeUnit.SECONDS)?.let(reader::read)?.let(got::add)
        assertEquals(listOf(News.What.QUESTION), got.map { it.what }); assertEquals(id, got[0].session); assertTrue(reader.settled().isEmpty())
        val step = JSONObject(core.ask("messages", "id" to id).getJSONArray("result").getJSONObject(1).toString()).getJSONArray("steps").getJSONObject(1).getJSONArray("calls").getJSONObject(0)
        p.link.send(JSONObject().put("id", 500).put("method", "tools.answer").put("params", JSONObject().put("sessionId", id).put("callId", step.getString("id")).put("decision", "no")).toString())
        val settled = HashSet<String>()
        while (got.size < 2 && System.nanoTime() < end) { p.heard.frames.poll(1, java.util.concurrent.TimeUnit.SECONDS)?.let(reader::read)?.let(got::add); settled += reader.settled() }
        assertEquals(News.What.DONE, got[1].what); assertEquals(setOf(id), settled)
    }
    @Test fun `says the same words as the core`() { val core = java.io.File("packages/core/src/server/protocol.ts").readText(); assertTrue(core.contains("PROTOCOL = '${HomeWay.PROTOCOL}'")); assertNotEquals(Words.line("p", "n"), Words.request("p", "n", "", "")) }
}

/** The computer goes away and comes back. A core of its own, because the others would notice. */
class AwayTest {
    @Test fun `comes back by itself when the computer does`() = Core().use { core -> Phone(core).use { p ->
        core.ask("away"); p.heard.until(Link.State.TRYING); assertThrows(IOException::class.java) { HomeWay(p.me.door).ask("/pair/wait", JSONObject()) }
        core.ask("back"); p.heard.until(Link.State.OPEN, 20); assertTrue(p.ask("sessions.list").getBoolean("ok"))
    } }
}
