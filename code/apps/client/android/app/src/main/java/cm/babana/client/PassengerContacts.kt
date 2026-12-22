package cm.babana.client

import android.app.Activity
import android.content.Intent
import android.provider.ContactsContract.CommonDataKinds.Phone
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

class PassengerContactsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(PassengerContacts(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class PassengerContacts(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  private var pending: Promise? = null
  private val request = 48231

  private val listener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != request) return
      val promise = pending ?: return
      pending = null
      val uri = data?.data
      if (resultCode != Activity.RESULT_OK || uri == null) {
        promise.resolve(null)
        return
      }
      context.runOnNativeModulesQueueThread {
        try {
          val selected = context.contentResolver.query(
            uri, arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER), null, null, null
          )?.use {
            check(it.moveToFirst())
            Arguments.createMap().apply {
              putString("name", it.getString(0).orEmpty())
              putString("phone", it.getString(1).orEmpty())
            }
          }
          promise.resolve(selected)
        } catch (_: Exception) {
          promise.reject("CONTACT", "Contact unavailable")
        }
      }
    }
  }

  init { context.addActivityEventListener(listener) }
  override fun getName() = "PassengerContacts"

  @ReactMethod
  fun pick(promise: Promise) {
    context.runOnUiQueueThread {
      if (pending != null) {
        promise.resolve(null)
        return@runOnUiQueueThread
      }
      pending = promise
      try {
        val activity = checkNotNull(context.currentActivity)
        activity.startActivityForResult(Intent(Intent.ACTION_PICK).setType(Phone.CONTENT_TYPE), request)
      } catch (_: Exception) {
        pending = null
        promise.reject("PICKER", "Picker unavailable")
      }
    }
  }

  override fun invalidate() {
    context.removeActivityEventListener(listener)
    pending = null
    super.invalidate()
  }
}
