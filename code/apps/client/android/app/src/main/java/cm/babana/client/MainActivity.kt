package cm.babana.client

import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "BabanaClient"

  override fun onCreate(savedInstanceState: Bundle?) {
    // Same launch as the driver app: the activity starts on AppTheme.Launch (the Babana logo),
    // goes back to the app theme before React Native draws, and keeps the logo as the window
    // background until the JavaScript has loaded -- no blank screen between the two splashes.
    setTheme(R.style.AppTheme)
    super.onCreate(savedInstanceState)
    window.setBackgroundDrawableResource(R.drawable.launch_screen)
    // Android 12+: hand the system splash over at once, the same logo is already underneath.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      splashScreen.setOnExitAnimationListener { view -> view.remove() }
    }
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
