package app.pocket

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import java.io.File
import java.security.Signature
import org.json.JSONObject

/** What lives as long as the program: the vault, the keys and the one line to the computer. The screen comes and goes. */
class App : Application() {
    val vault by lazy { Vault(File(noBackupFilesDir, "vault"), StoredSeal()) }
    /** The screen that can ask for the finger. */
    @Volatile var confirm: ((Signature) -> Signature)? = null
    val keys = StoredKeys { s -> (confirm ?: throw IllegalStateException("Open the app first."))(s) }
    val link by lazy { Link(keys::sign) }
    val lock = Lock()
    val tongue by lazy { Tongue({ assets.open(it) }, setting("language")) }
    /** One of our own texts, in the language of the page. */
    fun say(id: Int): String = tongue.of(getString(id))
    val main = Handler(Looper.getMainLooper())
    /** Somebody looks at the app right now. */
    @Volatile var shown = false

    override fun onCreate() {
        super.onCreate()
        Notices.prepare(this)
        // Copies for other apps are from last time.
        File(cacheDir, OUT).deleteRecursively()
        lock.minutes = setting("lock")?.toIntOrNull() ?: Lock.USUAL
        link.listen(object : Link.Listener { override fun state(state: Link.State) { if (state == Link.State.GONE) main.post { forget() } } })
        link.listen(Notices.Ear(this))
        paired()?.let { link.start(it) }
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() { override fun onAvailable(network: Network) = link.nudge() })
    }

    fun setting(name: String): String? = vault.get("setting $name")
    fun set(name: String, value: String?) = vault.put("setting $name", value)

    fun paired(): Paired? = setting("paired")?.let { JSONObject(it).run { Paired(Door(getString("host"), getInt("port"), getString("pin")), getString("phone")) } }
    fun pairedWith(p: Paired) { set("paired", JSONObject().put("host", p.door.host).put("port", p.door.port).put("pin", p.door.pin).put("phone", p.phone).toString()); link.start(p) }
    /** This phone was removed, or left. Nothing of the chats stays on it. */
    fun forget() { LinkService.stop(this); link.stop(); vault.wipe(); keys.drop(); File(cacheDir, OUT).deleteRecursively(); lock.minutes = Lock.USUAL; Notices.clear(this); keepTongue() }
    fun speak(language: String) { if (tongue.turn(language)) { set("language", null); keepTongue(); Notices.prepare(this) } }
    private fun keepTongue() { if (tongue.language != "en") set("language", tongue.language) }

    companion object { const val OUT = "out" }
}

/** Asks for the finger again when nobody looked at the app for some minutes. A new start always asks. */
class Lock(private val now: () -> Long = android.os.SystemClock::elapsedRealtime) {
    /** 0: off. */
    @Volatile var minutes = USUAL
    private var open = false
    private var left: Long? = null

    fun hidden() { if (left == null) left = now() }
    fun opened() { open = true; left = null }
    /** Whether the finger is needed before anything is shown. */
    fun needed(): Boolean {
        val l = left; left = null
        if (minutes == 0) return false
        if (l != null && now() - l >= minutes * 60_000L) open = false
        return !open
    }
    companion object { const val USUAL = 5 }
}
