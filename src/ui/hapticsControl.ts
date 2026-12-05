import { getLang, onLangChange, type Lang } from '../i18n';
import { canVibrate, getHapticLevel, knock, setHapticLevel } from '../input/haptics';
import './hapticsControl.css';

const TEXT: Record<Lang, { label: string; off: string; title: string }> = {
  en: {
    label: 'Vibration',
    off: 'Off',
    title: 'How strongly the dice knocking in the tray is felt in your hand',
  },
  lt: {
    label: 'Vibracija',
    off: 'Išjungta',
    title: 'Kaip stipriai rankoje jaučiasi į padėklą atsitrenkiantys kauliukai',
  },
};

/** Shortest gap between two test knocks while the slider is dragged (ms). */
const PREVIEW_GAP_MS = 110;

/**
 * Vibration strength slider (0 = off), shown only where the device can vibrate. Kept apart from
 * the main HUD; sits with the other settings, after the sound button. Moving it knocks once so
 * the new strength can be felt.
 */
export class HapticsControl {
  private readonly el: HTMLLabelElement;
  private readonly labelEl: HTMLSpanElement;
  private readonly valueEl: HTMLSpanElement;
  private readonly input: HTMLInputElement;
  private lastPreviewMs = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('label');
    this.el.className = 'haptics-control';
    this.el.hidden = !canVibrate();

    this.labelEl = document.createElement('span');
    this.labelEl.className = 'haptics-label';
    this.labelEl.setAttribute('aria-hidden', 'true');

    this.input = document.createElement('input');
    this.input.type = 'range';
    this.input.min = '0';
    this.input.max = '100';
    this.input.step = '10';
    this.input.value = String(Math.round(getHapticLevel() * 100));

    this.valueEl = document.createElement('span');
    this.valueEl.className = 'haptics-value';

    this.el.append(this.labelEl, this.input, this.valueEl);

    this.input.addEventListener('input', () => {
      setHapticLevel(Number(this.input.value) / 100);
      this.render();
      const now = performance.now();
      if (now - this.lastPreviewMs >= PREVIEW_GAP_MS) {
        this.lastPreviewMs = now;
        knock(0.7);
      }
    });

    const anchor = parent.querySelector('#btn-mute');
    if (anchor) anchor.after(this.el);
    else parent.appendChild(this.el);

    this.render();
    onLangChange(() => this.render());
  }

  private render(): void {
    const text = TEXT[getLang()];
    const pct = Number(this.input.value);
    this.labelEl.textContent = text.label;
    this.valueEl.textContent = pct === 0 ? text.off : `${pct}%`;
    this.el.title = text.title;
    this.input.setAttribute('aria-label', text.label);
    this.input.setAttribute('aria-valuetext', this.valueEl.textContent);
    this.el.classList.toggle('off', pct === 0);
  }
}
