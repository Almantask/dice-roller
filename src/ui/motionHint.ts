import { onLangChange, t } from '../i18n';
import './motionHint.css';

export type MotionHintState = 'enable' | 'idle' | 'gather' | 'shaking' | null;

const TEXT_KEY = {
  enable: 'motionHint.enable',
  idle: 'motionHint.idle',
  gather: 'motionHint.gather',
  shaking: 'motionHint.shaking',
} as const satisfies Record<Exclude<MotionHintState, null>, string>;

/**
 * A small pill under the header that tells the player what the phone's motion will do next.
 * Kept apart from the main HUD; tapping it also unlocks audio (motion alone cannot).
 */
export class MotionHint {
  private readonly el: HTMLButtonElement;
  private state: MotionHintState = null;

  constructor(parent: HTMLElement, onTap: () => void) {
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'motion-hint pointer-auto';
    this.el.hidden = true;
    this.el.addEventListener('click', onTap);
    // Sits where the Shake Mode banner does (which it replaces while the phone drives the tray)
    const shakeBanner = parent.querySelector('#shake-banner');
    if (shakeBanner) shakeBanner.after(this.el);
    else parent.appendChild(this.el);
    onLangChange(() => {
      if (this.state) this.el.textContent = t(TEXT_KEY[this.state]);
    });
  }

  set(state: MotionHintState): void {
    if (state === this.state) return;
    this.state = state;
    this.el.hidden = state === null;
    this.el.classList.toggle('active', state === 'shaking');
    this.el.classList.toggle('action', state === 'enable');
    document.documentElement.toggleAttribute('data-motion-shaking', state === 'shaking');
    if (state) this.el.textContent = t(TEXT_KEY[state]);
  }
}
