package cm.babana.driver

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import cm.babana.driver.online.OnlineServicePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Foreground service of an online driver (online/OnlineService.kt).
          add(OnlineServicePackage())
          add(cm.babana.driver.ringtone.RingtonePackage())
          add(cm.babana.driver.bubble.FloatingBubblePackage())
          add(cm.babana.driver.audio.AudioRecorderPackage())
          // One-tap location (location/LocationSettingsModule.kt).
          add(cm.babana.driver.location.LocationSettingsPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
