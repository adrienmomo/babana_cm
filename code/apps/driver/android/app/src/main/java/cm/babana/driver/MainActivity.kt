package cm.babana.driver

import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "BabanaDriver"

  override fun onCreate(savedInstanceState: Bundle?) {
    // The activity starts on AppTheme.Launch (the Babana logo); back to the app theme before
    // React Native draws, which then plays its own splash (BrandSplash) from the same logo.
    setTheme(R.style.AppTheme)
    super.onCreate(savedInstanceState)
    // The logo stays as the window background: React Native's root is empty until the JavaScript
    // has loaded, and without this the driver would see a blank screen between the two splashes.
    // Every screen paints its own background over it.
    window.setBackgroundDrawableResource(R.drawable.launch_screen)
    // Android 12+: the system splash would fade its logo out before handing over, a visible blink
    // since the same logo is already underneath. Hand over at once instead.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      splashScreen.setOnExitAnimationListener { view -> view.remove() }
    }
    // The driver app never lets the screen sleep (decision of 14 November): the map is the
    // driver's dashboard, and a proposal must be readable at a glance without unlocking.
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
