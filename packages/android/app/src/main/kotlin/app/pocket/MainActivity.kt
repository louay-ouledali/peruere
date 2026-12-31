package app.pocket

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.security.Signature
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors

/** The one screen: our own pages in a web view that can't reach the network, behind the finger. */
class MainActivity : FragmentActivity() {
    val app get() = application as App
    private lateinit var root: FrameLayout; private lateinit var cover: LinearLayout; private lateinit var coverText: TextView; private lateinit var coverButton: Button
    private var web: WebView? = null
    private val bridge = Bridge(this)
    /** Things that wait: files, pairing. One after the other, so pieces of a file stay in order. */
    val disk = Executors.newSingleThreadExecutor()
    private val slow = Executors.newCachedThreadPool()
    private var asking = false

    /** Starts another screen and waits for what it gives back. */
    private inner class Outside<I, O>(contract: ActivityResultContract<I, O>) {
        private var waiting: CompletableFuture<O>? = null
        private val launcher: ActivityResultLauncher<I> = registerForActivityResult(contract) { r -> waiting.also { waiting = null }?.complete(r) }
        fun go(input: I): CompletableFuture<O> {
            waiting?.cancel(false)
            val f = CompletableFuture<O>().also { waiting = it }
            try { launcher.launch(input) } catch (_: ActivityNotFoundException) { waiting = null; f.completeExceptionally(IllegalStateException("No app on this phone can do that.")) }
            return f
        }
    }
    private val permission = Outside(ActivityResultContracts.RequestPermission())
    private val gallery = Outside(ActivityResultContracts.PickMultipleVisualMedia(10))
    private val documents = Outside(ActivityResultContracts.OpenMultipleDocuments())
    private val camera = Outside(ActivityResultContracts.TakePicture())
    private val scan = Outside(ScanActivity.Contract())
    private val place = Outside(object : ActivityResultContract<Pair<String, String>, Uri?>() {
        override fun createIntent(context: android.content.Context, input: Pair<String, String>) = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(input.second).putExtra(Intent.EXTRA_TITLE, input.first)
        override fun parseResult(resultCode: Int, intent: Intent?): Uri? = intent?.data.takeIf { resultCode == RESULT_OK }
    })
    private val back = object : OnBackPressedCallback(false) { override fun handleOnBackPressed() = bridge.say("back") }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK); filterTouchesWhenObscured = true }
        val d = resources.displayMetrics.density
        coverText = TextView(this).apply { setTextColor(Color.WHITE); textSize = 22f; gravity = Gravity.CENTER; text = app.say(R.string.locked) }
        coverButton = Button(this).apply { text = app.say(R.string.unlock); isAllCaps = false; setTextColor(Color.WHITE); setBackgroundColor(getColor(R.color.crimson)); setOnClickListener { unlock() } }
        cover = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setBackgroundColor(Color.BLACK); isClickable = true; visibility = View.GONE
            setPadding((28 * d).toInt(), 0, (28 * d).toInt(), 0)
            addView(ImageView(context).apply { setImageResource(R.drawable.launcher_front); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams((168 * d).toInt(), (168 * d).toInt()))
            addView(coverText); addView(coverButton, LinearLayout.LayoutParams((160 * d).toInt(), (52 * d).toInt()).apply { topMargin = (22 * d).toInt() })
        }
        root.addView(cover, FrameLayout.LayoutParams(-1, -1))
        // The page ends above the bars and the keyboard, so it never has to know them.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, all -> all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()).let { v.setPadding(it.left, it.top, it.right, it.bottom) }; WindowInsetsCompat.CONSUMED }
        setContentView(root)
        onBackPressedDispatcher.addCallback(this, back)
        app.confirm = ::confirmNow
        if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) receive(intent)
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); receive(intent) }

    override fun onStart() {
        super.onStart()
        app.shown = true
        app.link.quiet = false
        app.paired()?.let { app.link.start(it); app.link.nudge(); if (app.setting("ring") == "on" && !LinkService.on) LinkService.start(this) }
        hideInOverview()
        if (app.paired() != null && app.lock.needed() && getSystemService(KeyguardManager::class.java).isDeviceSecure) { covered(true); if (!asking) unlock() } else open()
    }
    override fun onStop() {
        app.shown = false
        app.lock.hidden()
        app.link.quiet = true
        // Without the lasting notice Android would cut the line soon anyway. A short trip to the camera doesn't cost it.
        app.main.postDelayed({ if (!app.shown && !LinkService.on) app.link.stop() }, 60_000)
        super.onStop()
    }
    override fun onDestroy() {
        if (app.confirm == (::confirmNow)) app.confirm = null
        bridge.close(); web?.destroy(); web = null; disk.shutdown(); slow.shutdown()
        super.onDestroy()
    }

    /** The picture of the app among the open ones stays black while the lock is on. */
    fun hideInOverview() {
        val hide = app.lock.minutes != 0
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!hide)
        else if (hide) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
    private fun covered(on: Boolean) { cover.visibility = if (on) View.VISIBLE else View.GONE; web?.visibility = if (on) View.INVISIBLE else View.VISIBLE }
    private fun open() { app.lock.opened(); covered(false); if (web == null) load() }
    private fun unlock() = finger(app.say(R.string.unlock_title), null, null) { _, _ -> open() }

    /** Shows Android's own question for the finger, or the screen lock. Exactly one of both ends is reached. */
    private fun finger(title: String, text: String?, signature: Signature?, no: (String) -> Unit = {}, yes: (Signature?, Unit) -> Unit) {
        if (asking) return no("Another question is still open.")
        asking = true
        val p = BiometricPrompt(this, mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { asking = false; yes(result.cryptoObject?.signature, Unit) }
            override fun onAuthenticationError(code: Int, message: CharSequence) { asking = false; no(if (code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_CANCELED) "Not confirmed, so nothing was done." else message.toString()) }
        })
        val info = BiometricPrompt.PromptInfo.Builder().setTitle(title).setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL).setConfirmationRequired(true).apply { text?.let(::setSubtitle) }.build()
        try { if (signature == null) p.authenticate(info) else p.authenticate(info, BiometricPrompt.CryptoObject(signature)) } catch (e: RuntimeException) { asking = false; no("This phone can’t ask for the finger right now. ${e.message.orEmpty()}".trim()) }
    }
    /** The same, as something to wait for. */
    fun confirm(title: String, signature: Signature?): CompletableFuture<Signature?> = CompletableFuture<Signature?>().also { f -> runOnUiThread { finger(title, app.paired()?.door?.host, signature, { f.completeExceptionally(IllegalStateException(it)) }) { s, _ -> f.complete(s) } } }
    private fun confirmNow(s: Signature): Signature = wait(confirm(app.say(R.string.pair_title), s)) ?: throw IllegalStateException("Not confirmed.")
    fun <T> wait(f: CompletableFuture<T>): T = try { f.get() } catch (e: ExecutionException) { throw e.cause ?: e }

    /** Runs beside the screen. */
    fun beside(run: () -> Unit) { if (!slow.isShutdown) slow.execute(run) }

    @SuppressLint("SetJavaScriptEnabled")
    private fun load() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { covered(true); coverText.text = app.say(R.string.old_webview); coverButton.visibility = View.GONE; return }
        val debug = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        WebView.setWebContentsDebuggingEnabled(debug)
        val pages = Pages({ assets.open(it) }, app.vault::open)
        val w = WebView(this)
        w.setBackgroundColor(Color.BLACK)
        w.overScrollMode = View.OVER_SCROLL_NEVER
        w.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = false; allowFileAccess = false; allowContentAccess = false; setGeolocationEnabled(false); setSupportMultipleWindows(false); setSupportZoom(false)
            mediaPlaybackRequiresUserGesture = true; textZoom = (resources.configuration.fontScale * 100).toInt().coerceIn(85, 160)
        }
        w.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val u = request.url; val a = pages.answer(request.method, u.scheme, u.host, u.port, u.path)
                return WebResourceResponse(a.type, if (a.type.startsWith("text/")) "utf-8" else null, a.status, if (a.status == 200) "OK" else "No", a.headers, a.body)
            }
            /** The page never goes anywhere, only to itself when its language changed. A link the user touched opens in the browser. */
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean { if (request.isForMainFrame && request.url.toString() == "${Pages.ORIGIN}/") return false; if (request.hasGesture()) browse(request.url.toString()); return true }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { bridge.close(); root.removeView(view); view.destroy(); if (web === view) { web = null; if (app.shown) load() }; return true }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean = !debug
            /** Only the microphone, only for our own page. */
            override fun onPermissionRequest(request: PermissionRequest) {
                if (request.origin.toString().trimEnd('/') != Pages.ORIGIN || request.resources.toList() != listOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) return request.deny()
                allowed(Manifest.permission.RECORD_AUDIO).thenAccept { runOnUiThread { if (it) request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else request.deny() } }
            }
        }
        WebViewCompat.addWebMessageListener(w, "phone", setOf(Pages.ORIGIN)) { _, message, origin, mainFrame, reply ->
            if (mainFrame && origin.toString().trimEnd('/') == Pages.ORIGIN) message.data?.let { bridge.hear(it, reply) }
        }
        web = w
        root.addView(w, 0, FrameLayout.LayoutParams(-1, -1))
        w.loadUrl("${Pages.ORIGIN}/")
    }

    fun canGoBack(can: Boolean) { back.isEnabled = can }

    fun allowed(p: String): CompletableFuture<Boolean> = if (checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) CompletableFuture.completedFuture(true) else CompletableFuture<Boolean>().also { f -> runOnUiThread { permission.go(p).whenComplete { r, _ -> f.complete(r == true) } } }
    /** Since Android 17 an app has to ask before it may talk to other devices in the Wi-Fi. */
    fun near(): CompletableFuture<Boolean> = if (Build.VERSION.SDK_INT >= 37) allowed(Manifest.permission.ACCESS_LOCAL_NETWORK) else CompletableFuture.completedFuture(true)
    fun mayRing(): CompletableFuture<Boolean> = if (Build.VERSION.SDK_INT >= 33) allowed(Manifest.permission.POST_NOTIFICATIONS) else CompletableFuture.completedFuture(true)

    /** Called beside the screen. null: the user went back. */
    fun scanned(): String? { if (!wait(allowed(Manifest.permission.CAMERA))) throw IllegalStateException("The camera is needed to scan the code. Allow it in Android’s settings for this app."); return wait(onScreen { scan.go(Unit) }) }
    fun pick(what: String): List<Boxed> = when (what) {
        "gallery" -> wait(onScreen { gallery.go(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }).map(::take)
        "files" -> wait(onScreen { documents.go(arrayOf("*/*")) }).map(::take)
        "camera" -> photo()
        else -> throw IllegalArgumentException("Unknown.")
    }
    private fun <T> onScreen(run: () -> CompletableFuture<T>): CompletableFuture<T> = CompletableFuture<T>().also { f -> runOnUiThread { run().whenComplete { r, e -> if (e == null) f.complete(r) else f.completeExceptionally(e) } } }
    private fun photo(): List<Boxed> {
        if (!wait(allowed(Manifest.permission.CAMERA))) throw IllegalStateException("Allow the camera in Android’s settings for this app.")
        val file = File(File(cacheDir, App.OUT), "${UUID.randomUUID()}/Photo.jpg").apply { parentFile!!.mkdirs() }
        try {
            if (!wait(onScreen { camera.go(uriOf(file)) })) return emptyList()
            return listOf(file.inputStream().use { app.vault.take(it, "Photo.jpg", "image/jpeg", MOST) })
        } finally { file.parentFile!!.deleteRecursively() }
    }
    private fun uriOf(file: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", file)

    /** Takes a file of another app into the vault. */
    private fun take(uri: Uri): Boxed {
        if (!fromOutside(uri.scheme, uri.authority, packageName)) throw IllegalStateException("This file can’t be taken.")
        val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "File"
        return (contentResolver.openInputStream(uri) ?: throw IllegalStateException("This file can’t be read.")).use { app.vault.take(it, name, contentResolver.getType(uri) ?: "application/octet-stream", MOST) }
    }
    /** Something another app shares, or a touch on a notice. */
    private fun receive(i: Intent) {
        val session = i.getStringExtra(SESSION)
        if (session != null) bridge.go(session)
        if (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE) return
        val uris = if (i.action == Intent.ACTION_SEND) listOfNotNull(IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri::class.java)) else IntentCompat.getParcelableArrayListExtra(i, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
        val text = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.take(100_000)
        beside {
            var problem: String? = null
            val files = uris.take(10).mapNotNull { try { take(it) } catch (e: Exception) { problem = e.message ?: "This file can’t be read."; null } }
            runOnUiThread { bridge.shared(files, text, problem) }
        }
    }

    /** Gives a file to the place the user picks, or to another app. Called beside the screen. false: the user went back. */
    fun hand(file: File, type: String, to: String): Boolean {
        when (to) {
            "save" -> {
                val uri = wait(onScreen { place.go(file.name to type) }) ?: return false
                (contentResolver.openOutputStream(uri, "w") ?: throw IllegalStateException("This phone could not save it.")).use { out -> file.inputStream().use { it.copyTo(out) } }
                file.parentFile!!.deleteRecursively()
            }
            "share", "open" -> {
                val uri = uriOf(file); val send = to == "share"
                val i = Intent(if (send) Intent.ACTION_SEND else Intent.ACTION_VIEW).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = android.content.ClipData.newRawUri(null, uri); if (send) { this.type = type; putExtra(Intent.EXTRA_STREAM, uri) } else setDataAndType(uri, type) }
                try { startActivity(if (send) Intent.createChooser(i, null) else i) } catch (_: ActivityNotFoundException) { throw IllegalStateException("No app on this phone opens this kind of file. You can save it.") }
            }
            else -> throw IllegalArgumentException("Unknown.")
        }
        return true
    }
    fun browse(url: String) { val u = Uri.parse(url); if (u.scheme == "https" || u.scheme == "http") try { startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)) } catch (_: ActivityNotFoundException) { } }
    /** The screen stays on while somebody talks. */
    fun awake(on: Boolean) = runOnUiThread { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    fun systemPage(which: String) {
        val i = when (which) { "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS); "lock" -> Intent(Settings.ACTION_SECURITY_SETTINGS); else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)) }
        try { startActivity(i) } catch (_: ActivityNotFoundException) { }
    }
    fun isSecure(): Boolean = getSystemService(KeyguardManager::class.java).isDeviceSecure

    companion object { const val SESSION = "session"; /** As much as the computer takes. */ const val MOST = 100L * 1_048_576 }
}

/** Another app could name a file of this app, so that it gets sent. Only files other apps offer the usual way are taken. */
fun fromOutside(scheme: String?, authority: String?, own: String): Boolean = scheme == "content" && !authority.isNullOrEmpty() && authority.substringAfterLast('@').let { it != "$own.files" && !it.startsWith("$own.") }
