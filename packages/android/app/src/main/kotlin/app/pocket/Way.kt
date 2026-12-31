package app.pocket

import java.io.IOException
import java.net.Proxy
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.ConnectionSpec
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.TlsVersion
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONException
import org.json.JSONObject

/**
 * A way to the computer. At home it is a line straight to it. A relay later is another class behind the same interface:
 * who the computer is and who the phone is gets proven above it, so a way only has to carry.
 */
interface Way {
    /** One question and its answer, for pairing. Waits, so not on the screen's thread. */
    fun ask(at: String, body: JSONObject): JSONObject
    fun line(on: On): Line

    interface Line { fun send(text: String); fun close() }
    interface On { fun text(text: String); fun closed(why: Why) }
    /** UNKNOWN: the computer doesn't know this phone any more. FOREIGN: another computer answered. */
    enum class Why { CUT, UNKNOWN, FOREIGN }
}

/** Another key than the one from the scanned code. */
class ForeignKey : CertificateException("This is not the computer this phone was paired with.")
fun Throwable.isForeign(): Boolean = generateSequence(this) { it.cause }.take(10).any { it is ForeignKey }

/** Trusts one key and nothing else: no authority, no other certificate, however well it is signed. */
class OnlyThisKey(private val pin: String) : X509TrustManager {
    override fun checkClientTrusted(chain: Array<X509Certificate>, type: String): Unit = throw CertificateException("Not a server.")
    override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) {
        if (chain.isEmpty() || !MessageDigest.isEqual(pinOf(chain[0]).toByteArray(), pin.toByteArray())) throw ForeignKey()
    }
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

class HomeWay(private val door: Door) : Way {
    private val http = client(door.pin)
    private val base = "https://${door.host}:${door.port}"

    override fun ask(at: String, body: JSONObject): JSONObject {
        val answer = try {
            http.newCall(Request.Builder().url(base + at).post(body.toString().toByteArray().toRequestBody(JSON)).build()).execute()
        } catch (e: IOException) { throw IOException(if (e.isForeign()) FOREIGN else AWAY, e) }
        return answer.use { r ->
            val got = try { JSONObject(r.peekBody(16_384).string()) } catch (_: JSONException) { throw IOException(AWAY) }
            if (!r.isSuccessful) throw IOException(got.optString("error").ifEmpty { "That didn’t work." })
            got
        }
    }

    override fun line(on: Way.On): Way.Line {
        val ws = http.newWebSocket(Request.Builder().url("$base/app").header("Sec-WebSocket-Protocol", PROTOCOL).build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = on.text(text)
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1_000, null); on.closed(if (code == 4_003) Way.Why.UNKNOWN else Way.Why.CUT) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = on.closed(if (t.isForeign()) Way.Why.FOREIGN else Way.Why.CUT)
        })
        return object : Way.Line { override fun send(text: String) { ws.send(text) } override fun close() = ws.cancel() }
    }

    companion object {
        /** The same as PROTOCOL in the core. A test compares them. */
        const val PROTOCOL = "local-ai.v1"
        const val AWAY = "Your computer doesn’t answer. Is it on, and is this phone in the same Wi-Fi?"
        const val FOREIGN = "Another computer answered at this address, so nothing was sent. Scan the code on your own computer again."
        /** Bytes, not text: to a text OkHttp would add a charset, and the computer takes only exactly this type. */
        private val JSON = "application/json".toMediaType()
        private val shared = OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectTimeout(6, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).writeTimeout(20, TimeUnit.SECONDS).pingInterval(20, TimeUnit.SECONDS)
            .connectionSpecs(listOf(ConnectionSpec.Builder(ConnectionSpec.RESTRICTED_TLS).tlsVersions(TlsVersion.TLS_1_3).build()))
            .build()
        private fun client(pin: String): OkHttpClient {
            val only = OnlyThisKey(pin)
            return shared.newBuilder().sslSocketFactory(SSLContext.getInstance("TLS").apply { init(null, arrayOf(only), SecureRandom()) }.socketFactory, only).build()
        }
    }
}
