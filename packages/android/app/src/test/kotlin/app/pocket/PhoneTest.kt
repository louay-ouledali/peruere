package app.pocket

import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.security.GeneralSecurityException
import java.util.Random
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class LooseSeal : Seal {
    private var key: SecretKey? = null
    override fun close(data: ByteArray): ByteArray { val k = key ?: KeyGenerator.getInstance("AES").apply { init(256) }.generateKey().also { key = it }; return Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.ENCRYPT_MODE, k); iv + doFinal(data) } }
    override fun open(data: ByteArray): ByteArray = Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, key ?: throw GeneralSecurityException("gone"), GCMParameterSpec(128, data, 0, 12)); doFinal(data, 12, data.size - 12) }
    override fun drop() { key = null }
}

class DoorTest {
    private val pin = "A".repeat(42) + "_"
    @Test fun `reads the code of a computer at home`() { assertEquals(Door("192.168.1.20", 47615, pin) to "ABCD2345", Door.read("https://192.168.1.20:47615/#ABCD-2345.$pin")) }
    @Test fun `ignores every other code`() {
        for (bad in listOf("", "https://example.com", "https://8.8.8.8:47615/#ABCD-2345.$pin", "https://172.32.0.1:1/#ABCD-2345.$pin", "https://127.0.0.1:1/#ABCD-2345.$pin", "https://192.168.001.20:47615/#ABCD-2345.$pin", "https://192.168.1.20:70000/#ABCD-2345.$pin", "https://192.168.1.20:0/#ABCD-2345.$pin", "http://192.168.1.20:47615/#ABCD-2345.$pin",
            "https://192.168.1.20:47615/#ABCD-2345", "https://192.168.1.20:47615/#ABCD-2345.${pin}A", "https://192.168.1.20@evil.example:47615/#ABCD-2345.$pin", "https://192.168.1.300:47615/#ABCD-2345.$pin", "https://192.168.1.20:47615/#ABCD-2345.$pin\nhttps://192.168.1.21:1/")) assertNull(bad, Door.read(bad))
    }
}

class PagesTest {
    private val asked = ArrayList<String>(); private val id = "0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f"
    private val pages = Pages({ asked += it; if (it.contains("missing")) throw FileNotFoundException() else "x".byteInputStream() }, { if (it == id) "file".byteInputStream() else throw IOException() })
    private fun status(path: String?, method: String = "GET", scheme: String? = "https", host: String? = Pages.HOST, port: Int = -1) = pages.answer(method, scheme, host, port, path).status

    @Test fun `gives out our own files with the rule that shuts the web out`() { val a = pages.answer("GET", "https", Pages.HOST, -1, "/"); assertEquals(200, a.status); assertEquals("www/index.html", asked[0]); assertTrue(a.headers["Content-Security-Policy"]!!.startsWith("default-src 'none'")); assertEquals("text/javascript", pages.answer("GET", "https", Pages.HOST, -1, "/assets/a-B_1.js").type) }
    @Test fun `reaches nothing else`() {
        assertEquals(403, status("/", host = "example.com")); assertEquals(403, status("/", host = "192.168.1.20")); assertEquals(403, status("/", scheme = "http")); assertEquals(403, status("/", port = 8443)); assertEquals(403, status("/", method = "POST")); assertEquals(403, status("/", scheme = "file", host = "")); assertEquals(403, status(null))
        for (p in listOf("/../secret.js", "/assets/../../key.js", "/assets//x.js", "/a/b/c.js", "/assets/x.exe", "/assets/missing.js", "/assets/x", "/box/../key", "/box/$id/..", "/box/", "/.js")) assertEquals(p, 404, status(p))
    }
    @Test fun `a waiting file is never shown as a page`() { val a = pages.answer("GET", "https", Pages.HOST, -1, "/box/$id"); assertEquals(200, a.status); assertEquals("application/octet-stream", a.type); assertEquals("nosniff", a.headers["X-Content-Type-Options"]) }
    @Test fun `takes from other apps only what they really offer`() {
        assertTrue(fromOutside("content", "com.android.providers.media.documents", "app.x")); assertTrue(fromOutside("content", "0@media", "app.x"))
        for ((s, a) in listOf("file" to null, "file" to "", "content" to "app.x.files", "content" to "0@app.x.files", "content" to "app.x.androidx-startup", "content" to null, "android.resource" to "app.x", null to null)) assertFalse("$s $a", fromOutside(s, a, "app.x"))
    }
    @Test fun `asks for the finger in the phone's own words, for every request that needs it`() {
        val list = Regex("toEqual\\(\\[\\s*'accounts.back'.*?\\]\\)", RegexOption.DOT_MATCHES_ALL).find(File("packages/core/test/phone/app.test.ts").readText())!!.value
        val all = Regex("'([a-z.A-Z]+)'").findAll(list).map { it.groupValues[1] }.toList(); assertTrue(all.size > 30)
        assertEquals("no words for these", emptyList<String>(), (all + "tools.answer" + "sessions.update").filter { Asking.words(it).startsWith("Allow: ") })
        assertEquals("Allow: something.new", Asking.words("something.new"))
    }
}

class TongueTest {
    private val asked = ArrayList<String>()
    private val files = mapOf("words/de.json" to "{\"Locked\":\"Gesperrt\",\"Allow: {0}\":\"Erlauben: {0}\",\"Remove a phone\":\"\"}", "words/fr.json" to "{half")
    private fun tongue(first: String?) = Tongue({ asked += it; (files[it] ?: throw FileNotFoundException()).byteInputStream() }, first)

    @Test fun `says its own words in the language of the page`() {
        val t = tongue(null); assertEquals("Locked", t.of("Locked")); assertTrue(asked.isEmpty())
        assertTrue(t.turn("de")); assertFalse(t.turn("de")); assertEquals("Gesperrt", t.of("Locked")); assertEquals("Erlauben: x.y", Asking.words("x.y", t::of))
        assertEquals("Load a model", t.of("Load a model")); assertEquals("Remove a phone", t.of("Remove a phone"))
        assertTrue(t.turn("en")); assertEquals("Locked", t.of("Locked"))
    }
    @Test fun `stays English when a language is unknown or its file is broken`() {
        for (l in listOf("../de", "DE", "", "xx")) assertEquals("en", tongue(l).language)
        assertTrue(asked.isEmpty()); assertEquals("Locked", tongue("fr").of("Locked"))
    }
}

class VaultTest {
    private val folder = scratch(); private val seal = LooseSeal(); private val vault = Vault(folder, seal)
    private fun raw(): String = folder.walk().filter { it.isFile }.joinToString("") { String(it.readBytes(), Charsets.ISO_8859_1) + it.name }

    @Test fun `keeps words, and nobody can read them from the disk`() { vault.put("chats", "secret words é🙂"); assertEquals("secret words é🙂", Vault(folder, seal).get("chats")); assertFalse(raw().contains("secret")); assertFalse(raw().contains("chats")); vault.put("chats", null); assertNull(vault.get("chats")) }
    @Test fun `notices when pieces were swapped or changed`() {
        vault.put("a", "one"); vault.put("b", "two"); val (x, y) = File(folder, "words").listFiles()!!.toList(); val was = x.readBytes(); x.writeBytes(y.readBytes()); y.writeBytes(was); assertNull(vault.get("a")); assertNull(vault.get("b"))
    }
    @Test fun `keeps files of every size, byte for byte`() {
        for (n in listOf(0, 1, Vault.PIECE - 1, Vault.PIECE, Vault.PIECE + 1, 3 * Vault.PIECE, 300_000)) { val data = ByteArray(n).also { Random(n.toLong()).nextBytes(it) }; val b = vault.take(data.inputStream(), "a.bin", "x/y", 1_000_000); assertEquals(n.toLong(), b.bytes); assertArrayEquals("$n", data, vault.open(b.id).use { it.readBytes() }); assertEquals(b, vault.about(b.id)) }
    }
    @Test fun `notices a file that was cut, turned around or damaged`() {
        val b = vault.take(ByteArray(3 * Vault.PIECE).inputStream(), "a", "x/y", 1_000_000); val f = File(File(folder, "box"), b.id); val good = f.readBytes(); val one = Vault.PIECE + 28
        for (bad in listOf(good.copyOf(2 * one), good.copyOfRange(one, 2 * one) + good.copyOf(one) + good.copyOfRange(2 * one, good.size), good.copyOf(good.size - 1), good + good.copyOf(one), good.clone().also { it[100] = (it[100] + 1).toByte() })) { f.writeBytes(bad); assertThrows(IOException::class.java) { vault.open(b.id).use { it.readBytes() } } }
    }
    @Test fun `takes no file that is too large, and leaves nothing of it`() { assertThrows(IOException::class.java) { vault.take(ByteArray(200_000).inputStream(), "a", "x/y", 100_000) }; assertTrue(File(folder, "box").list()!!.isEmpty()) }
    @Test fun `opens only its own files`() { for (bad in listOf("../key", "", "key", "../../x")) { assertNull(vault.about(bad)); assertThrows(IOException::class.java) { vault.open(bad) }; vault.drop(bad) } }
    @Test fun `sweeps what nobody waits for`() { val a = vault.take("a".byteInputStream(), "a", "x/y", 9); val b = vault.take("b".byteInputStream(), "b", "x/y", 9); vault.sweep(setOf(a.id), 0); assertEquals(2, vault.boxed().size); vault.sweep(setOf(a.id), Long.MAX_VALUE); assertEquals(listOf(a), vault.boxed()) }
    @Test fun `after a wipe nothing is left, and it can start anew`() { vault.put("a", "one"); vault.wipe(); assertFalse(folder.exists()); assertNull(vault.get("a")); vault.put("a", "two"); assertEquals("two", vault.get("a")) }
    @Test fun `starts empty when the key of the phone is gone`() { vault.put("a", "one"); val other = Vault(folder, LooseSeal()); assertNull(other.get("a")); other.put("a", "two"); assertEquals("two", other.get("a")) }

    @Test fun `makes harmful names harmless`() {
        for ((bad, good) in listOf("../../etc/passwd" to "passwd", "C:\\Windows\\x.exe" to "x.exe", "photo\u202Egpj.exe" to "photogpj.exe", "a\u0000b\n.txt" to "ab.txt", ".." to "File", "" to "File", "/" to "File", "a:b?.pdf" to "a_b_.pdf", ".htaccess" to "htaccess", "ok name é.pdf" to "ok name é.pdf")) assertEquals(good, safeName(bad))
        assertEquals("x".repeat(100) + ".jpeg", safeName("x".repeat(500) + ".jpeg")); assertTrue(safeName("🙂".repeat(300)).length <= 100)
    }
}

class LockTest {
    private var now = 0L; private val lock = Lock { now }
    @Test fun `asks at the start and after some minutes away`() {
        assertTrue(lock.needed()); lock.opened(); assertFalse(lock.needed())
        lock.hidden(); now += 4 * 60_000; assertFalse(lock.needed()); lock.hidden(); now += 5 * 60_000; assertTrue(lock.needed()); assertTrue("still, until it was shown", lock.needed()); lock.opened(); assertFalse(lock.needed())
    }
    @Test fun `counts from the first moment away`() { lock.opened(); lock.hidden(); now += 3 * 60_000; lock.hidden(); now += 3 * 60_000; assertTrue(lock.needed()) }
    @Test fun `can be turned off`() { lock.minutes = 0; assertFalse(lock.needed()) }
}

class EyesTest {
    @Test fun `reads the code the computer shows`() {
        val text = "https://192.168.1.20:47615/#ABCD-2345.${"A".repeat(43)}"; val m = com.google.zxing.qrcode.QRCodeWriter().encode(text, com.google.zxing.BarcodeFormat.QR_CODE, 400, 400); val stride = 448
        val light = ByteArray(stride * 399 + 400) { val x = it % stride; val y = it / stride; if (x < 400 && m[x, y]) 20 else (220).toByte() }
        assertEquals(text, QrReader().read(light, stride, 400, 400)); assertNotNull(Door.read(text)); assertNull(QrReader().read(ByteArray(stride * 400), stride, 400, 400))
    }
}
