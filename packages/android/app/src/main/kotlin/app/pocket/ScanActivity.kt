package app.pocket

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContract
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors

/** Reads the code on the computer's screen. No picture is kept, and any other code is ignored. */
class ScanActivity : ComponentActivity() {
    class Contract : ActivityResultContract<Unit, String?>() {
        override fun createIntent(context: Context, input: Unit) = Intent(context, ScanActivity::class.java)
        override fun parseResult(resultCode: Int, intent: Intent?): String? = intent?.getStringExtra(CODE).takeIf { resultCode == RESULT_OK }
    }
    private fun say(id: Int): String = (application as App).say(id)
    private val eyes = Executors.newSingleThreadExecutor()
    private val reader = QrReader()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val view = PreviewView(this)
        val hint = TextView(this).apply { setTextColor(Color.WHITE); setBackgroundColor(0xCC000000.toInt()); textSize = 17f; gravity = Gravity.CENTER; text = say(R.string.scan_hint); val p = (24 * resources.displayMetrics.density).toInt(); setPadding(p, p, p, p) }
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK); addView(view); addView(hint, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM)) }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, all -> all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()).let { v.setPadding(it.left, it.top, it.right, it.bottom) }; WindowInsetsCompat.CONSUMED }
        setContentView(root)
        val coming = ProcessCameraProvider.getInstance(this)
        coming.addListener({
            try {
                val look = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                look.setAnalyzer(eyes) { it.use(::read) }
                coming.get().bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, Preview.Builder().build().apply { surfaceProvider = view.surfaceProvider }, look)
            } catch (_: Exception) { hint.text = say(R.string.scan_no_camera) }
        }, mainExecutor)
    }
    private fun read(i: ImageProxy) {
        val y = i.planes[0]; val all = ByteArray(y.buffer.remaining()).also { y.buffer.get(it) }
        val text = reader.read(all, y.rowStride, i.width, i.height) ?: return
        if (Door.read(text) != null) runOnUiThread { if (!isFinishing) { setResult(RESULT_OK, Intent().putExtra(CODE, text)); finish() } }
    }
    override fun onDestroy() { eyes.shutdown(); super.onDestroy() }

    companion object { private const val CODE = "code" }
}

/** Finds a code in the brightness of a picture. */
class QrReader {
    private val reader = MultiFormatReader().apply { setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE), DecodeHintType.TRY_HARDER to true)) }
    fun read(light: ByteArray, stride: Int, width: Int, height: Int): String? = try {
        // The last row may be shorter than the others.
        val whole = if (light.size >= stride * height) light else light.copyOf(stride * height)
        reader.decodeWithState(BinaryBitmap(HybridBinarizer(PlanarYUVLuminanceSource(whole, stride, height, 0, 0, width, height, false)))).text
    } catch (_: NotFoundException) { null } finally { reader.reset() }
}
