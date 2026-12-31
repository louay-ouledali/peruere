package app.pocket

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/** Seals the one key of the vault. On a phone the key store does it, in tests a stand-in. */
interface Seal { fun close(data: ByteArray): ByteArray; fun open(data: ByteArray): ByteArray; fun drop() }

/** A file that waits on this phone. */
data class Boxed(val id: String, val name: String, val type: String, val bytes: Long, val at: Long) {
    fun json(): JSONObject = JSONObject().put("id", id).put("name", name).put("type", type).put("bytes", bytes).put("at", at)
}

/**
 * What stays on the phone, encrypted: the last chats, words that wait, files that wait. Each piece is bound to its name and its place,
 * so pieces can't be swapped, cut off or put in another order without it being noticed.
 */
class Vault(private val folder: File, private val seal: Seal) {
    private val words = File(folder, "words"); private val box = File(folder, "box")
    private val random = SecureRandom()
    private var key: SecretKeySpec? = null

    @Synchronized private fun key(): SecretKeySpec {
        key?.let { return it }
        val file = File(folder, "key")
        val old = if (file.exists()) try { seal.open(file.readBytes()) } catch (_: GeneralSecurityException) { null } else null
        // Without its key nothing here can be read again, so it goes.
        val raw = old ?: ByteArray(32).also { random.nextBytes(it); folder.deleteRecursively(); folder.mkdirs(); replace(file, seal.close(it)) }
        words.mkdirs(); box.mkdirs()
        return SecretKeySpec(raw, "AES").also { key = it }
    }
    private fun lock(data: ByteArray, size: Int, about: String): ByteArray {
        val nonce = ByteArray(NONCE).also { random.nextBytes(it) }
        val c = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key(), GCMParameterSpec(128, nonce)); updateAAD(about.toByteArray()) }
        return nonce + c.doFinal(data, 0, size)
    }
    private fun unlock(data: ByteArray, size: Int, about: String): ByteArray {
        if (size < MORE) throw GeneralSecurityException("Too short.")
        return Cipher.getInstance(CIPHER).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, NONCE)); updateAAD(about.toByteArray()) }.doFinal(data, NONCE, size - NONCE)
    }
    private fun replace(file: File, data: ByteArray) {
        val next = File(file.path + ".next")
        next.outputStream().use { it.write(data); it.fd.sync() }
        if (!next.renameTo(file)) throw IOException("This phone could not save it.")
    }
    private fun fileOf(name: String): File = File(words, MessageDigest.getInstance("SHA-256").digest(name.toByteArray()).joinToString("") { "%02x".format(it) })

    @Synchronized fun put(name: String, value: String?) {
        key()
        if (value == null) { fileOf(name).delete(); return }
        val b = value.toByteArray(); replace(fileOf(name), lock(b, b.size, "word $name"))
    }
    @Synchronized fun get(name: String): String? {
        key()
        val f = fileOf(name)
        return try { if (f.exists()) f.readBytes().let { String(unlock(it, it.size, "word $name")) } else null } catch (_: GeneralSecurityException) { null } catch (_: IOException) { null }
    }

    /** Takes a file in, piece by piece, so a large one doesn't fill the memory. */
    fun take(from: InputStream, name: String, type: String, most: Long): Boxed {
        val id = UUID.randomUUID().toString(); key()
        val file = File(box, id)
        try {
            var total = 0L; var i = 0
            file.outputStream().use { out ->
                var now = from.piece()
                while (true) {
                    val next = if (now.size == PIECE) from.piece() else ByteArray(0)
                    total += now.size
                    if (total > most) throw IOException("This file is too large. ${most shr 20} MB is the most.")
                    out.write(lock(now, now.size, "box $id ${i++} ${next.isEmpty()}"))
                    if (next.isEmpty()) break
                    now = next
                }
            }
            val b = Boxed(id, safeName(name), type.take(100), total, System.currentTimeMillis()); val about = b.json().toString().toByteArray()
            replace(File(box, "$id.about"), lock(about, about.size, "about $id"))
            return b
        } catch (e: Exception) { file.delete(); throw e }
    }
    fun about(id: String): Boxed? {
        val f = File(box, "$id.about")
        if (!ID.matches(id) || !f.exists()) return null
        return try { JSONObject(f.readBytes().let { String(unlock(it, it.size, "about $id")) }).run { Boxed(id, getString("name"), getString("type"), getLong("bytes"), getLong("at")) } } catch (_: Exception) { null }
    }
    fun open(id: String): InputStream {
        val b = about(id) ?: throw IOException("This file is not here any more.")
        return object : InputStream() {
            val from = File(box, id).inputStream().buffered(); var piece = ByteBuffer.allocate(0); var left = b.bytes; var i = 0; val sealed = ByteArray(PIECE + MORE); var ended = false
            fun more(): Boolean {
                if (ended) return false
                val n = from.full(sealed); from.mark(1); val last = from.read() < 0; if (!last) from.reset()
                piece = try { ByteBuffer.wrap(unlock(sealed, n, "box $id ${i++} $last")) } catch (e: GeneralSecurityException) { throw IOException("This file is damaged.", e) }
                left -= piece.remaining(); ended = last
                if (last && left != 0L) throw IOException("This file is damaged.")
                return piece.hasRemaining()
            }
            override fun read(): Int = if (piece.hasRemaining() || more()) piece.get().toInt() and 255 else -1
            override fun read(b: ByteArray, off: Int, len: Int): Int { if (len == 0) return 0; if (!piece.hasRemaining() && !more()) return -1; return minOf(len, piece.remaining()).also { piece.get(b, off, it) } }
            override fun available(): Int = piece.remaining()
            override fun close() = from.close()
        }
    }
    fun boxed(): List<Boxed> = (box.list() ?: emptyArray()).filter(ID::matches).mapNotNull(::about).sortedBy { it.at }
    fun drop(id: String) { if (ID.matches(id)) { File(box, "$id.about").delete(); File(box, id).delete() } }
    /** Files nobody waits for any more. Fresh ones stay: they may be on their way into a message. */
    fun sweep(keep: Set<String>, before: Long) { for (f in box.listFiles() ?: emptyArray()) { val id = f.name.take(36); if (id !in keep && f.lastModified() < before) f.delete() } }
    /** Nothing stays, and the key is gone, so what the memory chip still holds can't be read. */
    @Synchronized fun wipe() { key = null; folder.deleteRecursively(); seal.drop() }

    private fun InputStream.full(into: ByteArray): Int { var n = 0; while (n < into.size) { val r = read(into, n, into.size - n); if (r < 0) break; n += r }; return n }
    private fun InputStream.piece(): ByteArray { val b = ByteArray(PIECE); val n = full(b); return if (n == PIECE) b else b.copyOf(n) }

    companion object {
        const val PIECE = 65_536; private const val NONCE = 12; private const val MORE = NONCE + 16; private const val CIPHER = "AES/GCM/NoPadding"
        val ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    }
}

/** A name from outside as a plain file name: no way to another folder, no hidden signs that turn it around, not too long. */
fun safeName(name: String): String {
    val plain = name.substringAfterLast('/').substringAfterLast('\\').replace(Regex("""[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]"""), "").replace(Regex("""[<>:"|?*]"""), "_").trim().trim('.').trim()
    val dot = plain.lastIndexOf('.'); val end = if (dot > 0 && plain.length - dot <= 12) plain.substring(dot) else ""
    return (plain.dropLast(end.length).take(100).trimEnd { it.isWhitespace() || it.isHighSurrogate() } + end).ifEmpty { "File" }
}
