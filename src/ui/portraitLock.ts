import { onLangChange, t } from '../i18n';

/**
 * Keeps phones in portrait. The Android app asks for portrait in its manifest, but Android 16+
 * ignores that on large screens and a mobile browser cannot be locked outside fullscreen, so on a
 * touch device held sideways this covers the game with a "turn your phone upright" card.
 */

const STYLE = `
#portrait-guard {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 24px;
  background: #0c0907;
  color: #efe4ce;
  font-family: 'Cinzel', Georgia, 'Times New Roman', serif;
  font-size: 18px;
  text-align: center;
  touch-action: none;
}
#portrait-guard.is-on { display: flex; }
#portrait-guard svg { width: 64px; height: 64px; color: #e5ac56; animation: portrait-guard-turn 2.4s ease-in-out infinite; }
@keyframes portrait-guard-turn {
  0%, 25% { transform: rotate(-90deg); }
  55%, 100% { transform: rotate(0deg); }
}
@media (prefers-reduced-motion: reduce) { #portrait-guard svg { animation: none; } }
`;

const PHONE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
<rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><line x1="10.5" y1="18.5" x2="13.5" y2="18.5"/></svg>`;

/** A phone or tablet: touch is the main input and there is no hover. */
function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse) and (hover: none)').matches;
}

/** Sideways by the screen itself, so a soft keyboard squashing the viewport does not count. */
function isLandscape(): boolean {
  const type = window.screen.orientation?.type;
  if (type) return type.startsWith('landscape');
  return window.matchMedia('(orientation: landscape)').matches;
}

export function installPortraitLock(): void {
  // Ask the browser to lock too; it only agrees in fullscreen or an installed web app.
  const orientation = window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  orientation?.lock?.('portrait').catch(() => undefined);

  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const guard = document.createElement('div');
  guard.id = 'portrait-guard';
  guard.setAttribute('role', 'alert');
  guard.innerHTML = `${PHONE_ICON}<p></p>`;
  const text = guard.querySelector('p')!;
  document.body.appendChild(guard);

  const update = (): void => {
    text.textContent = t('common.rotatePortrait');
    guard.classList.toggle('is-on', isTouchDevice() && isLandscape());
  };
  update();
  window.screen.orientation?.addEventListener('change', update);
  window.addEventListener('resize', update);
  onLangChange(update);
}

installPortraitLock();
