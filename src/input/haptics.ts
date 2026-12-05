import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Short knocks felt in the hand. In the Android app they go to the native vibrator through the
 * app's own Knock plugin (android/.../KnockPlugin.java): a WebView blocks `navigator.vibrate`
 * until the screen has been tapped, and motion casting never taps it. In a browser,
 * `navigator.vibrate` is used where it exists.
 */
interface KnockPlugin {
  knock(options: { strength: number }): Promise<void>;
}

const native = Capacitor.isNativePlatform();
const Knock = registerPlugin<KnockPlugin>('Knock');

/** One knock; `strength` 0..1 sets how long and (on the phone) how hard it is. */
export function knock(strength: number): void {
  const s = Math.min(1, Math.max(0, strength));
  if (native) {
    void Knock.knock({ strength: s }).catch(() => undefined);
    return;
  }
  if (typeof navigator.vibrate === 'function') navigator.vibrate(Math.round(10 + s * 18));
}
