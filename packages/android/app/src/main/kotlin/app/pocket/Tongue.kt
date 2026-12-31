package app.pocket

import java.io.InputStream
import org.json.JSONObject

/**
 * What the phone says itself, in the language of the page: the question at the finger, the lock and the notices.
 * The page only names the language. The words come with the app, so the page can't put others in their place.
 */
class Tongue(private val asset: (String) -> InputStream, first: String?) {
    @Volatile var language = known(first); private set
    @Volatile private var words = read(language)

    /** Whether it changed. */
    fun turn(to: String): Boolean { val now = known(to); if (now == language) return false; words = read(now); language = now; return true }
    /** Something without a translation stays as it was written. */
    fun of(text: String): String = words[text]?.takeIf { it.isNotBlank() } ?: text

    private fun known(l: String?): String = l?.takeIf { it in OTHERS } ?: "en"
    private fun read(l: String): Map<String, String> = if (l == "en") emptyMap() else try { JSONObject(asset("words/$l.json").use { String(it.readBytes()) }).let { all -> all.keys().asSequence().associateWith { all.getString(it) } } } catch (_: Exception) { emptyMap() }

    companion object { private val OTHERS = setOf("de", "fr") }
}
