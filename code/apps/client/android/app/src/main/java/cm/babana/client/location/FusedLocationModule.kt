package cm.babana.client.location

import android.Manifest
import android.content.pm.PackageManager
import android.location.Location
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * The phone's position from Google Play Services' fused provider (decision of 13 December): Wi-Fi,
 * cell towers and GPS together, so a position comes within a second or two, even indoors. Until
 * then it came from `@react-native-community/geolocation`, whose high accuracy listens to the GPS
 * chip alone -- minutes indoors, and the client saw « La localisation prend du temps ». The
 * library's own Play Services mode was not used: it ignores the timeout and leaks a location
 * request when two readings overlap. JS side: `NativeModules.BabanaFusedLocation`
 * (`src/location.ts`), which keeps the library for phones without Play Services.
 */
class FusedLocationModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

  private val client by lazy { LocationServices.getFusedLocationProviderClient(context) }

  override fun getName(): String = "BabanaFusedLocation"

  /** False without Google Play Services: JS reads the position through the library instead. */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun isAvailable(): Boolean =
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS

  /**
   * One position: a known one younger than `maxAgeMs` at once, otherwise the first one the fused
   * provider delivers, whatever its source -- Wi-Fi or cell towers before the satellites, without
   * waiting for a better one (`setWaitForAccurateLocation(false)`: by default a high-accuracy
   * request holds back its first imprecise positions). Not `getCurrentLocation`: nothing says it
   * returns an imprecise position rather than wait for the GPS until its duration runs out.
   * Rejects with `PERMISSION_DENIED`, `TIMEOUT` (nothing within `timeoutMs`) or `UNAVAILABLE`.
   */
  @ReactMethod
  fun getCurrentPosition(maxAgeMs: Double, timeoutMs: Double, promise: Promise) {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) !=
        PackageManager.PERMISSION_GRANTED) {
      promise.reject("PERMISSION_DENIED", "Location permission not granted")
      return
    }
    val request =
        LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, ONE_SHOT_INTERVAL_MS)
            .setWaitForAccurateLocation(false)
            .setMaxUpdateAgeMillis(maxAgeMs.toLong())
            .setMaxUpdates(1)
            .setDurationMillis(timeoutMs.toLong())
            .build()
    val handler = Handler(Looper.getMainLooper())
    var settled = false
    lateinit var timeout: Runnable
    val callback =
        object : LocationCallback() {
          override fun onLocationResult(result: LocationResult) {
            val location = result.lastLocation ?: return
            if (settled) return
            settled = true
            handler.removeCallbacks(timeout)
            client.removeLocationUpdates(this)
            promise.resolve(toMap(location))
          }
        }
    timeout = Runnable {
      if (settled) return@Runnable
      settled = true
      client.removeLocationUpdates(callback)
      promise.reject("TIMEOUT", "No position within ${timeoutMs.toLong()} ms")
    }
    try {
      client
          .requestLocationUpdates(request, callback, Looper.getMainLooper())
          .addOnFailureListener { error ->
            if (settled) return@addOnFailureListener
            settled = true
            handler.removeCallbacks(timeout)
            promise.reject("UNAVAILABLE", error.message, error)
          }
      handler.postDelayed(timeout, timeoutMs.toLong())
    } catch (error: SecurityException) {
      promise.reject("PERMISSION_DENIED", error.message, error)
    } catch (error: Exception) {
      // Play Services missing or too old.
      promise.reject("UNAVAILABLE", error.message, error)
    }
  }

  private fun toMap(location: Location): WritableMap =
      Arguments.createMap().apply {
        putDouble("latitude", location.latitude)
        putDouble("longitude", location.longitude)
        putDouble("accuracy", location.accuracy.toDouble())
      }

  private companion object {
    // Only describes the request; the first position comes as soon as the provider has one.
    const val ONE_SHOT_INTERVAL_MS = 1_000L
  }
}
