package dev.photonic.excalibur

import android.os.Build
import android.util.Log
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * A Capacitor plugin that handles the `ACCESS_LOCAL_NETWORK` runtime permission.
 *
 * Apps targeting Android 17 (API 37) or higher cannot connect to local network addresses (as
 * defined in https://developer.android.com/privacy-and-security/local-network-definition) unless
 * the user grants this permission.
 *
 * On older Android versions the permission does not exist and local network access is always
 * allowed.
 */
@CapacitorPlugin(
    name = "LocalNetwork",
    permissions = [Permission(strings = ["android.permission.ACCESS_LOCAL_NETWORK"], alias = LocalNetworkPlugin.ALIAS)]
)
class LocalNetworkPlugin : Plugin() {
    companion object {
        const val ALIAS = "localNetwork"
        private const val TAG = "LocalNetworkPlugin"
        private const val MIN_ENFORCED_SDK = 37
    }

    // Helper functions
    private fun isEnforced(): Boolean = Build.VERSION.SDK_INT >= MIN_ENFORCED_SDK
    private fun isGranted(): Boolean = !isEnforced() || getPermissionState(ALIAS) == PermissionState.GRANTED
    private fun resolveStatus(call: PluginCall) {
        val result = JSObject()
        result.put("granted", isGranted())
        call.resolve(result)
    }

    // Main functions
    /**
     * Checks whether the app may access the local network, without prompting the user.
     *
     * @param call the plugin call object used to resolve the request; always resolves with
     *      type `{ granted: boolean }`
     */
    @PluginMethod
    fun checkAccess(call: PluginCall) {
        Log.d(TAG, "Checking local network access")
        resolveStatus(call)
    }

    /**
     * Requests access to the local network, prompting the user if needed.
     *
     * @param call the plugin call object used to resolve or reject the request. Resolves with type
     *      `{ granted: boolean }` once the user has responded
     */
    @PluginMethod
    fun requestAccess(call: PluginCall) {
        if (isGranted()) {
            resolveStatus(call)
            return
        }

        Log.d(TAG, "Requesting local network access")
        requestPermissionForAlias(ALIAS, call, "accessCallback")
    }

    @PermissionCallback
    private fun accessCallback(call: PluginCall) {
        resolveStatus(call)
    }
}
