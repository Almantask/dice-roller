package lt.zemaitija.kauliukai;

import android.content.Context;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Knocks of dice against the tray, felt in the hand.
 * A WebView blocks navigator.vibrate until the screen has been tapped, and motion casting
 * never taps it, so the knocks go to the vibrator directly.
 *
 * knock({ strength, level }): strength (0..1) is how hard this die hit; level (0..1) is the
 * player's vibration setting. Together they set the amplitude, where the motor supports it,
 * and the length (22–55 ms: shorter pulses do not spin up many motors).
 */
@CapacitorPlugin(name = "Knock")
public class KnockPlugin extends Plugin {

    private Vibrator vibrator;

    @Override
    public void load() {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = manager != null ? manager.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
    }

    @PluginMethod
    public void knock(PluginCall call) {
        call.resolve();
        if (vibrator == null || !vibrator.hasVibrator()) return;
        double strength = clamp01(call.getDouble("strength", 0.5));
        double level = clamp01(call.getDouble("level", 1.0));
        if (level <= 0) return;

        long durationMs = Math.round(22 + strength * 33);
        int amplitude;
        if (vibrator.hasAmplitudeControl()) {
            amplitude = (int) Math.max(1, Math.min(255, Math.round(255 * level * (0.5 + 0.5 * strength))));
        } else {
            // Without amplitude control only the length can follow the setting
            amplitude = VibrationEffect.DEFAULT_AMPLITUDE;
            durationMs = Math.max(12, Math.round(durationMs * (0.4 + 0.6 * level)));
        }
        VibrationEffect effect = VibrationEffect.createOneShot(durationMs, amplitude);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Game feedback: follows the media vibration setting, not touch feedback (often off)
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA));
        } else {
            vibrator.vibrate(effect);
        }
    }

    private static double clamp01(Double v) {
        if (v == null || v.isNaN()) return 0;
        return Math.max(0.0, Math.min(1.0, v));
    }
}
