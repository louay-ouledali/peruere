package app.pocket

import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.Base64

/** Where the computer is, and the digest of its key. The app talks to that key and to no other. */
data class Door(val host: String, val port: Int, val pin: String) {
    companion object {
        private val CODE = Regex("""https://(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})/#([A-HJKMNP-Z2-9]{4}-?[A-HJKMNP-Z2-9]{4})\.([A-Za-z0-9_-]{43})""")

        /** What the code on the computer's screen says, with the one-time code. null when it is any other code. */
        fun read(scanned: String): Pair<Door, String>? {
            val (host, port, code, pin) = (CODE.matchEntire(scanned.trim()) ?: return null).destructured
            val parts = host.split('.').map { it.toInt() }
            // Only addresses of home networks, written the one usual way.
            if (parts.any { it > 255 } || parts.joinToString(".") != host || !home(parts) || port.toInt() !in 1..65_535) return null
            return Door(host, port.toInt(), pin) to code.replace("-", "")
        }
        private fun home(p: List<Int>): Boolean = p[0] == 10 || (p[0] == 192 && p[1] == 168) || (p[0] == 172 && p[1] in 16..31)
    }
}

/** What is signed. The same words as in the core, in phone/proof.ts. */
object Words {
    fun line(pin: String, number: String): String = "local-ai phone line\n$pin\n$number"
    fun pair(pin: String, code: String, phone: String, owner: String): String = "local-ai phone pair\n$pin\n$code\n$phone\n$owner"
    fun request(pin: String, number: String, method: String, text: String): String = "local-ai owner request\n$pin\n$number\n$method\n$text"
}

fun pinOf(certificate: X509Certificate): String = Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(certificate.publicKey.encoded))
fun ByteArray.base64(): String = Base64.getEncoder().encodeToString(this)
