package lt.zemaitija.kauliukai;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Short, sharp vibrations for dice knocking inside the tray in your hand.
 * A WebView blocks navigator.vibrate until the screen has been tapped, and motion casting
 * never taps it, so the knocks go to the vibrator directly. Strength (0..1) sets both how
 * long the click is (10–28 ms) and, where the motor supports it, how hard.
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

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void knock(PluginCall call) {
        if (vibrator == null || !vibrator.hasVibrator()) return;
        double strength = Math.max(0.0, Math.min(1.0, call.getDouble("strength", 0.5)));
        long durationMs = Math.round(10 + strength * 18);
        int amplitude = vibrator.hasAmplitudeControl()
            ? (int) Math.round(40 + strength * 215)
            : VibrationEffect.DEFAULT_AMPLITUDE;
        vibrator.vibrate(VibrationEffect.createOneShot(durationMs, amplitude));
    }
}
