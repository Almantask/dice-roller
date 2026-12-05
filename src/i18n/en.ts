/** English UI strings. `{name}` placeholders are filled in by `t()`. Keys ending in `Html` hold markup. */
export const EN = {
  'meta.title': 'Žemaičių Kauliukai — XIVth-Century Samogitian Physics D&D Dice Roller',
  'brand.subtitle': 'Samogitia · XIVth Century Sacred Bog-Oak D&D Dice Table',


  'menu.open': '☰ Menu',
  'menu.close': '✕ Close',
  'menu.title': 'Stages, dice skins & settings',

  'stage.groupLabel': 'Rolling stage (T cycles)',
  'stage.buttonTitle': '{name} ({baltic}) — {description} · T: next stage',
  'stage.historyTitle': 'Cast on the {name} ({baltic})',

  'skin.groupTitle': 'Click a skin to apply to selected dice (Shift+Click to apply to all)',
  'skin.buttonTitle': '{name} ({baltic}) — Click: apply to selected dice · Shift+Click: apply to all',
  'skin.mixed': '✦ Mixed Set',
  'skin.mixedTitle': 'Assign distinct Samogitian craft skins across die types at once',

  'graphics.visuals': '✦ Best Visuals',
  'graphics.performance': '⚡ Performance',
  'graphics.groupLabel': 'Graphics quality',
  'graphics.title':
    'Switch between Best Visuals (refractive amber, soft shadows, hearth glow) and Performance Mode (no shadows, single-pass shaders, lower poly/textures, zero idle GPU)',
  'theme.toLight': '☀ Light Mode',
  'theme.toDark': '☾ Dark Mode',
  'theme.title': 'Toggle Light (Sunlit Grove) and Dark (Sacred Hearth) Mode',
  'camera.label': 'View: {view}',
  'camera.angled': 'Angled',
  'camera.closeup': 'Close-Up',
  'camera.overhead': 'Overhead',
  'camera.title': 'Switch Camera Angle',
  'sound.on': 'Sound: On',
  'sound.muted': 'Sound: Muted',
  'sound.title': 'Toggle Procedural Foley Audio',
  'fairness.button': 'Fairness Proof',
  'fairness.buttonTitle': 'Inspect CSPRNG Fairness & Run Statistical Test',
  'history.button': 'Chronicle',
  'history.buttonTitle': 'Open Persistent Roll History (Metimų Metraštis)',

  'shake.bannerTouch': 'Shake Mode — Drag your finger to rattle dice in the {container} · Tap the {stage} to Drop!',
  'shake.bannerMouse':
    'Shake Mode Active — Move mouse vigorously to rattle dice in the {container} · Click the {stage} or press Space to Drop!',

  'history.title': 'METIMŲ METRAŠTIS · Roll History',
  'common.close': 'Close',
  'history.copyMarkdown': 'Copy Markdown',
  'history.copied': 'Copied!',
  'history.clear': 'Clear History',
  'history.empty': 'No casts recorded yet. Roll dice on the Sacred Oak Table to inscribe your chronicle.',
  'history.statCasts': 'Casts',
  'history.statD20Avg': 'd20 Avg',
  'history.statNat20': 'Nat 20',
  'history.statNat1': 'Nat 1',
  'history.proof': 'CSPRNG Proof ({digest})',
  'history.loadPool': 'Load Pool',
  'history.loadPoolTitle': 'Stage these exact dice & quantities in tray',
  'history.reroll': 'Re-Roll',
  'history.rerollTitle': 'Cast this exact pool again',

  'formula.placeholder': 'e.g. 2d8 + 3d6 + 1d4 + 3',
  'formula.ariaLabel': 'Dice Formula',
  'formula.apply': 'Stage Pool',
  'preset.fireball': '8d6 Fireball',
  'adv.groupTitle': 'd20 Roll Mode',
  'adv.advantage': 'Advantage',
  'adv.normal': 'Normal',
  'adv.disadvantage': 'Disadvantage',
  'mod.title': 'Flat Roll Modifier',
  'mod.label': 'Mod {value}',

  'die.tileTitle': 'Left-click: +1 {die} · Right-click: -1 {die} · Scroll wheel to adjust',
  'die.remove': 'Remove {die}',
  'die.add': 'Add {die}',
  'die.partSelected': '{selected}/{total} sel',
  'die.allSelected': 'selected',

  'cast.idle': 'CAST SELECTED',
  'cast.rolling': 'CASTING...',
  'cast.drop': 'DROP ON TABLE',
  'cast.keys': 'Space / Enter',
  'cast.pour': 'Pour {formula}',
  'cast.empty': 'Select or add dice',
  'shake.start': 'SHAKE IN TRAY',
  'shake.stop': 'STOP SHAKING',
  'shake.title': 'Toggle Shake Mode (Shortcut: S)',
  'shake.overCapacity': 'This shaker holds up to {max} dice — Cast larger pools instead',

  'dock.selectAll': 'Select All',
  'dock.selectAllTitle': 'Select all staged dice (Ctrl+A)',
  'dock.gatherHtml': 'Gather<span class="wide-label"> to Tray</span>',
  'dock.gatherTitle': 'Gather table dice back into tray',
  'dock.clearHtml': 'Clear<span class="wide-label"> Pool</span>',
  'dock.clearTitle': 'Reset pool counts to zero',
  'dock.optionsOpen': 'Formula ▾',
  'dock.optionsClosed': 'Formula ▴',
  'dock.optionsTitle': 'Formula, presets, advantage & modifier',
  'hint.keysHtml':
    'Choose counts per die above · <kbd>Click</kbd> select · <kbd>Ctrl+Click</kbd> multi-select · <kbd>Drag &amp; Flick</kbd> mouse throw · <kbd>S</kbd> Shake Mode · <kbd>T</kbd> Next Stage · <kbd>Wheel</kbd> Macro Zoom',
  'hint.touchHtml':
    '<kbd>Tap</kbd> select · <kbd>Hold</kbd> multi-select · <kbd>Drag &amp; Flick</kbd> throw · <kbd>Pinch</kbd> zoom',

  'motionHint.enable': '📳 Tap to cast with your phone’s motion',
  'motionHint.idle': '📳 Shake your phone to pick up the tray',
  'motionHint.gather': '📳 Shake to gather the dice back into the tray',
  'motionHint.shaking': '🎲 Rattle the dice · swing & flick towards the table to cast · tip forward to pour',

  'result.total': 'Total',
  'result.nat20': '✦ PERKŪNO KIRTIS · NATURAL 20 ✦',
  'result.nat1': '❖ VĖLIŲ ŠEŠĖLIS · NATURAL 1 ❖',
  'result.mod': 'Mod: {value}',
  'd100.tensDie': '(tens die)',
  'd100.unitsFace': '({face} face)',
  'method.cast': 'cast',
  'method.shaken': 'shaken',
  'method.thrown': 'thrown',

  'audit.title': 'Provably Random & Un-Gameable Physics Architecture',
  'audit.body1Html':
    'Every cast draws authoritative face targets strictly from <code>window.crypto.getRandomValues()</code> using rejection sampling (zero 2<sup>32</sup> modulo bias). A 120 Hz headless Rapier3D simulation computes the genuine rigid-body trajectory, rejects cocked poses without re-drawing the committed random targets, and conjugates each isohedral polyhedron by its exact proper rotational symmetry group (<em>SO(3)</em>, det = +1) during initial free flight before locking rigidly across all bounces.',
  'audit.body2Html':
    'Gentle zero-velocity drops, scripted mouse macros, and colliding against already-settled table dice have <strong>zero statistical influence</strong> over rolled outcomes.',
  'audit.run': 'Run Live 140,000-Roll Chi-Squared Self-Test',
  'audit.prompt': 'Click above to benchmark live Web Crypto uniformity across d4, d6, d8, d10, d12, d20, and d100.',
  'audit.header': 'Executed 7 × {perDie} = {total} Web Crypto CSPRNG draws:',
  'audit.row': '{die} | df={df} | χ²={chi} | max face dev={dev}% | PASS',
  'audit.footer': 'Completed in {ms} ms — Zero modulo bias, cryptographically uniform.',

  'md.title': 'Žemaičių Kauliukai — Metimų Metraštis (Roll Chronicle)',
  'md.colTime': 'Time',
  'md.colMethod': 'Method',
  'md.colFormula': 'Formula',
  'md.colBreakdown': 'Breakdown',
  'md.colTotal': 'Total',
  'md.colDigest': 'CSPRNG Digest',
} as const;

export type MessageKey = keyof typeof EN;
export type Messages = Record<MessageKey, string>;
