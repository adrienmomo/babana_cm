package cm.babana.driver.audio

import android.media.MediaRecorder
import android.os.Build
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.util.UUID

/**
 * Enregistrement audio du centre de sécurité (28 novembre) : `MediaRecorder`, AAC mono 32 kbit/s
 * dans un conteneur MPEG-4 (`.m4a`) -- environ 240 ko par minute, pour un forfait compté. Le
 * fichier vit dans le stockage privé de l'app (`files/audio/`) : il survit à une relance tant
 * qu'il n'a pas été téléversé, et l'app le supprime ensuite (`delete`).
 *
 * La durée maximale est aussi posée ici (`setMaxDuration`) : l'enregistrement s'arrête même si
 * l'app JS ne répond plus. `stop()` rend alors le fichier déjà terminé.
 *
 * JS : `NativeModules.BabanaAudioRecorder` (src/audioRecording.ts). Aucune dépendance ajoutée.
 */
class AudioRecorderModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var startedAt = 0L
  private var finished: Pair<File, Long>? = null

  override fun getName(): String = "BabanaAudioRecorder"

  @ReactMethod
  fun start(maxDurationMs: Double, promise: Promise) {
    try {
      release()
      finished = null
      val dir = File(context.filesDir, "audio").apply { mkdirs() }
      val output = File(dir, "${UUID.randomUUID()}.m4a")
      val next =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context)
          else @Suppress("DEPRECATION") MediaRecorder()
      next.apply {
        setAudioSource(MediaRecorder.AudioSource.MIC)
        setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        setAudioChannels(1)
        setAudioSamplingRate(22_050)
        setAudioEncodingBitRate(32_000)
        setMaxDuration(maxDurationMs.toInt())
        setOutputFile(output.absolutePath)
        setOnInfoListener { _, what, _ ->
          if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) finish()
        }
        prepare()
        start()
      }
      recorder = next
      file = output
      startedAt = SystemClock.elapsedRealtime()
      promise.resolve(null)
    } catch (error: Exception) {
      release()
      promise.reject("AUDIO_START_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    if (recorder != null) finish()
    val done = finished
    finished = null
    if (done == null) {
      promise.resolve(null)
      return
    }
    val (output, durationMs) = done
    promise.resolve(
        Arguments.createMap().apply {
          putString("uri", "file://${output.absolutePath}")
          putDouble("durationMs", durationMs.toDouble())
          putDouble("sizeBytes", output.length().toDouble())
        })
  }

  @ReactMethod
  fun delete(uri: String) {
    val path = uri.removePrefix("file://")
    val target = File(path)
    // Seulement nos propres fichiers : jamais un chemin hors de files/audio.
    if (target.parentFile?.canonicalPath == File(context.filesDir, "audio").canonicalPath) target.delete()
  }

  private fun finish() {
    val current = recorder ?: return
    val output = file
    val durationMs = SystemClock.elapsedRealtime() - startedAt
    try {
      current.stop()
      if (output != null) finished = output to durationMs
    } catch (_: RuntimeException) {
      // Arrêté avant d'avoir reçu le moindre échantillon : le fichier est inutilisable.
      output?.delete()
    }
    release()
  }

  private fun release() {
    recorder?.release()
    recorder = null
    file = null
  }

  override fun invalidate() {
    finish()
    super.invalidate()
  }
}
