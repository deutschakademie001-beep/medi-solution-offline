package com.dropsolutions.business;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

@CapacitorPlugin(name = "DeviceLicense")
public class DeviceLicensePlugin extends Plugin {
    private static final String PREFS_NAME = "drop_license_prefs";
    private static final String KEY_DEVICE_ID = "device_id";
    private static final String KEY_FIRST_OPENED_AT = "first_opened_at";
    private static final String KEY_MAX_SEEN_AT = "max_seen_at";
    private static final String KEY_LICENSE_PAYLOAD = "license_payload";
    private static final String KEY_LICENSE_SIGNATURE = "license_signature";
    private static final String KEY_LICENSE_PUBLIC_KEY = "license_public_key";
    private static final long TRIAL_DURATION_MS = 15L * 24L * 60L * 60L * 1000L;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String getOrCreateDeviceId(SharedPreferences sp) {
        String existing = sp.getString(KEY_DEVICE_ID, null);
        if (existing != null && !existing.isEmpty()) {
            return existing;
        }
        String androidId = Settings.Secure.getString(
            getContext().getContentResolver(),
            Settings.Secure.ANDROID_ID
        );
        String seed = (androidId != null && !androidId.isEmpty() && !"9774d56d682e549c".equals(androidId))
            ? androidId
            : UUID.randomUUID().toString();
        String shortHash = sha256Hex(seed + ":" + Build.BRAND + ":" + Build.MODEL).substring(0, 12).toUpperCase();
        String formatted = "DROP-" + shortHash.substring(0, 4) + "-" + shortHash.substring(4, 8) + "-" + shortHash.substring(8, 12);
        sp.edit().putString(KEY_DEVICE_ID, formatted).apply();
        return formatted;
    }

    private String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] bytes = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : bytes) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return UUID.randomUUID().toString().replace("-", "");
        }
    }

    @PluginMethod
    public void getTrialState(PluginCall call) {
        SharedPreferences sp = prefs();
        String deviceId = getOrCreateDeviceId(sp);
        long now = System.currentTimeMillis();
        long firstOpenedAt = sp.getLong(KEY_FIRST_OPENED_AT, 0L);
        long maxSeenAt = sp.getLong(KEY_MAX_SEEN_AT, 0L);

        if (firstOpenedAt <= 0L) {
            firstOpenedAt = now;
            maxSeenAt = now;
            sp.edit()
                .putLong(KEY_FIRST_OPENED_AT, firstOpenedAt)
                .putLong(KEY_MAX_SEEN_AT, maxSeenAt)
                .apply();
        }

        boolean clockTampered = now < (maxSeenAt - 60_000L);
        long effectiveNow = Math.max(now, maxSeenAt);
        if (effectiveNow > maxSeenAt) {
            sp.edit().putLong(KEY_MAX_SEEN_AT, effectiveNow).apply();
        }

        long elapsedMs = Math.max(0L, effectiveNow - firstOpenedAt);
        long remainingMs = Math.max(0L, TRIAL_DURATION_MS - elapsedMs);
        int daysRemaining = (int) Math.ceil(remainingMs / (24.0 * 60.0 * 60.0 * 1000.0));
        if (remainingMs <= 0L) {
            daysRemaining = 0;
        }

        String payload = sp.getString(KEY_LICENSE_PAYLOAD, null);
        String signature = sp.getString(KEY_LICENSE_SIGNATURE, null);
        String publicKeyPem = sp.getString(KEY_LICENSE_PUBLIC_KEY, null);
        boolean hasLicense = payload != null && !payload.isEmpty() && signature != null && !signature.isEmpty();

        JSObject ret = new JSObject();
        ret.put("deviceId", deviceId);
        ret.put("firstOpenedAt", firstOpenedAt);
        ret.put("effectiveNow", effectiveNow);
        ret.put("daysRemaining", daysRemaining);
        ret.put("trialExpired", elapsedMs >= TRIAL_DURATION_MS);
        ret.put("clockTampered", clockTampered);
        ret.put("hasLicense", hasLicense);
        ret.put("licensePayload", payload);
        ret.put("licenseSignature", signature);
        ret.put("licensePublicKeyPem", publicKeyPem);
        ret.put("deviceModel", Build.MANUFACTURER + " " + Build.MODEL);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveLicense(PluginCall call) {
        String payload = call.getString("payload", "");
        String signature = call.getString("signature", "");
        String publicKeyPem = call.getString("publicKeyPem", "");
        if (payload == null || payload.isEmpty() || signature == null || signature.isEmpty()) {
            call.reject("Missing license payload or signature");
            return;
        }
        prefs().edit()
            .putString(KEY_LICENSE_PAYLOAD, payload)
            .putString(KEY_LICENSE_SIGNATURE, signature)
            .putString(KEY_LICENSE_PUBLIC_KEY, publicKeyPem != null ? publicKeyPem : "")
            .apply();
        call.resolve();
    }

    @PluginMethod
    public void clearLicense(PluginCall call) {
        prefs().edit()
            .remove(KEY_LICENSE_PAYLOAD)
            .remove(KEY_LICENSE_SIGNATURE)
            .remove(KEY_LICENSE_PUBLIC_KEY)
            .apply();
        call.resolve();
    }
}
