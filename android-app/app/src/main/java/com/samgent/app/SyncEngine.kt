package com.samgent.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object SyncEngine {
    fun pullConfig(prefs: Prefs, api: ApiClient) {
        try {
            val remote = api.getConfig()
            prefs.applyServerConfig(remote)
        } catch (_: Exception) {
            // keep local cache
        }
    }

    fun run(
        context: Context,
        prefs: Prefs,
        forceAll: Boolean = false,
        wifiOnly: JSONArray? = null,
    ): JSONObject {
        val api = ApiClient(prefs)
        pullConfig(prefs, api)

        val now = System.currentTimeMillis()
        val collected = mutableListOf<String>()
        val failures = mutableListOf<String>()

        val sms = if (forceAll || prefs.isDue("sms", now)) {
            collected += "sms"
            guard(failures, "sms") { Collectors.collectSms(context) }
        } else {
            JSONArray()
        }
        val gps = if (forceAll || prefs.isDue("gps", now)) {
            collected += "gps"
            guard(failures, "gps") { TelemetryCollectors.collectGps(context) }
        } else {
            JSONArray()
        }
        val networkSignal = if (forceAll || prefs.isDue("networkSignal", now)) {
            collected += "networkSignal"
            guard(failures, "networkSignal") { TelemetryCollectors.collectNetworkSignal(context) }
        } else {
            JSONArray()
        }
        val networkType = if (forceAll || prefs.isDue("networkType", now)) {
            collected += "networkType"
            guard(failures, "networkType") { TelemetryCollectors.collectNetworkType(context) }
        } else {
            JSONArray()
        }
        val battery = if (forceAll || prefs.isDue("battery", now)) {
            collected += "battery"
            guard(failures, "battery") { TelemetryCollectors.collectBattery(context) }
        } else {
            JSONArray()
        }
        val wifiSignal = if (forceAll || prefs.isDue("wifiSignal", now)) {
            collected += "wifiSignal"
            guard(failures, "wifiSignal") { TelemetryCollectors.collectWifiSignal(context) }
        } else {
            JSONArray()
        }
        val wifi = JSONArray()
        for (i in 0 until wifiSignal.length()) wifi.put(wifiSignal.getJSONObject(i))
        if (wifiOnly != null) {
            for (i in 0 until wifiOnly.length()) wifi.put(wifiOnly.getJSONObject(i))
        }
        val publicIp = if (forceAll || prefs.isDue("publicIp", now)) {
            collected += "publicIp"
            guard(failures, "publicIp") { TelemetryCollectors.collectPublicIp { api.whoami() } }
        } else {
            JSONArray()
        }

        val empty =
            sms.length() == 0 &&
                gps.length() == 0 &&
                networkSignal.length() == 0 &&
                networkType.length() == 0 &&
                battery.length() == 0 &&
                wifi.length() == 0 &&
                publicIp.length() == 0
        if (empty) {
            // Nothing to upload; still mark due kinds so empty checks do not spin.
            stampCollected(prefs, collected, now)
            return withWarnings(JSONObject().put("ok", true).put("skipped", true), failures)
        }

        val result = api.ingest(
            sms = sms,
            gps = gps,
            networkSignal = networkSignal,
            networkType = networkType,
            battery = battery,
            wifi = wifi,
            publicIp = publicIp,
        )
        stampCollected(prefs, collected, now)
        return withWarnings(result, failures)
    }

    private fun guard(failures: MutableList<String>, label: String, block: () -> JSONArray): JSONArray {
        return try {
            block()
        } catch (e: Exception) {
            failures += label
            JSONArray()
        }
    }

    private fun withWarnings(result: JSONObject, failures: List<String>): JSONObject {
        if (failures.isEmpty()) return result
        val arr = JSONArray()
        for (item in failures) arr.put(item)
        return result.put("warnings", arr)
    }

    private fun stampCollected(prefs: Prefs, keys: List<String>, now: Long) {
        for (key in keys) {
            prefs.setLastCollectedAt(key, now)
        }
    }
}
