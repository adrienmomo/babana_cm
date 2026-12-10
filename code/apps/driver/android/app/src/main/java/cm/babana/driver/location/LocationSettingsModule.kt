package cm.babana.driver.location

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.location.LocationManager
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority

/**
 * One-tap location (decision of 10 December). When the phone's location is switched off,
 * `requestEnable` shows the Google Play Services dialog that switches it on in place, instead of
 * sending the user to the system settings. JS side: `NativeModules.BabanaLocationSettings`.
 *
 * `requestEnable` resolves, never rejects:
 * - `"enabled"`: location is on (already, or the user accepted the dialog);
 * - `"denied"`: the user refused the dialog;
 * - `"unavailable"`: no dialog can be shown (no Play Services, no activity, device policy) --
 *   the caller falls back to the system settings.
 */
class LocationSettingsModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), ActivityEventListener {

  private var pending: Promise? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun getName(): String = "BabanaLocationSettings"

  private fun locationEnabled(): Boolean {
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    return manager != null && LocationManagerCompat.isLocationEnabled(manager)
  }

  @ReactMethod
  fun isLocationEnabled(promise: Promise) {
    promise.resolve(locationEnabled())
  }

  @ReactMethod
  fun requestEnable(promise: Promise) {
    if (locationEnabled()) {
      promise.resolve("enabled")
      return
    }
    val activity = context.currentActivity
    if (activity == null) {
      promise.resolve("unavailable")
      return
    }
    // A second request while the dialog is up: the first one is answered as refused, the dialog
    // result goes to the latest caller.
    pending?.resolve("denied")
    pending = null

    val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, UPDATE_INTERVAL_MS).build()
    val settings = LocationSettingsRequest.Builder().addLocationRequest(request).setAlwaysShow(true).build()
    try {
      LocationServices.getSettingsClient(activity)
          .checkLocationSettings(settings)
          .addOnSuccessListener { promise.resolve("enabled") }
          .addOnFailureListener { error ->
            if (error is ResolvableApiException) {
              try {
                pending = promise
                error.startResolutionForResult(activity, REQUEST_CODE)
              } catch (_: IntentSender.SendIntentException) {
                pending = null
                promise.resolve("unavailable")
              }
            } else {
              promise.resolve("unavailable")
            }
          }
    } catch (_: Exception) {
      // Play Services missing or too old.
      promise.resolve("unavailable")
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != REQUEST_CODE) return
    val promise = pending ?: return
    pending = null
    promise.resolve(if (resultCode == Activity.RESULT_OK) "enabled" else "denied")
  }

  override fun onNewIntent(intent: Intent) = Unit

  private companion object {
    // Identifies this dialog's result among the activity results.
    const val REQUEST_CODE = 0x10C8
    // Only describes the accuracy asked of the dialog; no location request is ever started here.
    const val UPDATE_INTERVAL_MS = 10_000L
  }
}
