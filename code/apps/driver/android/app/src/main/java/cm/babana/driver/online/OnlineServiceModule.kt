package cm.babana.driver.online

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * JS side: `NativeModules.BabanaOnlineService` (src/location/background.ts). `show` starts the
 * service on first call and only updates its notification afterwards; `hide` stops it.
 */
class OnlineServiceModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

  override fun getName(): String = "BabanaOnlineService"

  @ReactMethod
  fun show(text: String) {
    // A location-type foreground service started without location permission is a crash on
    // Android 14+, not an error: never start it before the permission is granted. JS calls again
    // at every capture and refresh, so the service starts as soon as the driver allows it.
    if (!OnlineService.running && !hasLocationPermission()) return
    try {
      OnlineService.show(context, text)
    } catch (error: Exception) {
      // Start from the background refused (Android 12+): retried at the next call.
    }
  }

  @ReactMethod
  fun hide() {
    OnlineService.hide(context)
  }

  /**
   * Whether the phone's location switch is on (1 December): with it off, the driver cannot go
   * online -- the home screen greys the toggle and lists "turn location on". React Native has no
   * API for it.
   */
  @ReactMethod
  fun isLocationEnabled(promise: Promise) {
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    promise.resolve(manager != null && LocationManagerCompat.isLocationEnabled(manager))
  }

  // `PROVIDERS_CHANGED` -> JS `LOCATION_PROVIDERS_CHANGED` event, registered only while JS listens:
  // the home screen hears the switch flipped from the quick settings without polling.
  private var providersReceiver: BroadcastReceiver? = null

  @ReactMethod
  fun addListener(eventName: String) {
    if (providersReceiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receiverContext: Context, intent: Intent) {
        context
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(LOCATION_PROVIDERS_CHANGED, null)
      }
    }
    ContextCompat.registerReceiver(
        context, receiver, IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION), ContextCompat.RECEIVER_EXPORTED)
    providersReceiver = receiver
  }

  @ReactMethod
  fun removeListeners(count: Double) {
    // The JS side keeps a single subscription per screen and removes it on unmount; the receiver
    // is released with the module (`invalidate`).
  }

  override fun invalidate() {
    providersReceiver?.let { runCatching { context.unregisterReceiver(it) } }
    providersReceiver = null
    super.invalidate()
  }

  private fun hasLocationPermission(): Boolean =
      listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).any {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
      }

  companion object {
    const val LOCATION_PROVIDERS_CHANGED = "BabanaLocationProvidersChanged"
  }
}
