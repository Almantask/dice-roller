# Plan: Playtesting & Google Play 14-Day Closed Testing

This plan achieves **two goals in one 18-day run**:
1. **Pass Google Play's 12-Testers / 14-Days Closed Testing gate on the first try** with authentic engagement telemetry and a documented mid-cycle update.
2. **Validate physics feel, device performance, and the $1.99 Early Supporter + 3-Web-Code funnel** across real Android hardware and live D&D sessions before public launch.

---

## 1. End-to-End Timeline

| Window | Milestone | Success Exit Criterion |
|---|---|---|
| **Days −3 → 0** | Deploy [`workers/license-api/`](../../workers/license-api/README.md), verify `privacy.html` is live on GitHub Pages, upload `.aab` #1 (`npm run android:bundle`) to Closed Testing (`Alpha`), create `early_supporter_pack` ($1.99), attach Google Group + **All Countries** | Track badge reads **"Available to testers"** (do **not** share links earlier) |
| **Days 1 → 2** | Onboard **18–20 real Android testers** (6–8 buffer above Google's 12-tester minimum) | Play Console Closed Testing dashboard shows **≥ 16 opted-in active installs** |
| **Days 3 → 6** | Run **Hardware, Motion-Cast, 3-Cast Trial & Live D&D Session** tests; log bugs and UX friction | Zero crashes/ANRs in Play Console **Android Vitals**; ≥ 3 concrete UX improvements identified |
| **Day 7** | Build & upload **v1.0.1 `.aab`** (`npm run android:bundle`) addressing early tester feedback + send 60-second feedback form | ≥ 12 testers update via Play Store and complete at least 1 roll session on v1.0.1 |
| **Days 8 → 14** | Run **License-Tester $0.00 Checkout + 3-Code Web Redemption** tests with trusted subset; keep ≥ 12 testers opted in without interruption | 14-day continuous counter turns **green** in Play Console; 0 billing or code-sync bugs |
| **Day 15+** | Submit **Apply for Production** questionnaire; keep testers opted-in until Production is approved (~2–4 days) | Production access granted; promote latest `.aab` to Production |

**Critical rule:** Never let active opt-ins dip below 12 during Days 1–14. If 13 testers join and 2 uninstall on Day 11, Google resets the entire 14-day clock to Day 0. Recruit **18–20 physical Android phones** upfront and ask everyone to keep the app installed for **18 days** (until Production approval finishes).

---

## 2. Pre-Flight Setup Checklist (Before Recruiting Testers)

- [ ] **Privacy Policy URL Live:** Confirm `https://almantask.github.io/dice-roller/privacy.html` ([`public/privacy.html`](../../public/privacy.html)) loads publicly and paste that URL into **Play Console → App content → Privacy policy**.
- [ ] **Cloudflare Worker Live:** Deploy [`workers/license-api/`](../../workers/license-api/README.md) with `LICENSE_KV`, `ED25519_PRIVATE_KEY_PKCS8_B64`, and `GOOGLE_SERVICE_ACCOUNT_JSON`.
- [ ] **Production Env Vars Set:** Set `VITE_LICENSE_API_URL` and `VITE_LICENSE_PUBLIC_KEY` in both `.env.production` (for the `.aab` build) and GitHub Actions Variables ([`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)).
- [ ] **Signed Release `.aab` Uploaded:** Run `npm run android:bundle` (signed with `~/.android-keys/dice-roller/release.jks`) and upload the delivered `.aab` from `C:\Android Builds` to **Closed testing → Alpha**.
- [ ] **Google Group Connected:** Create `zemaiciu-kauliukai-testers@googlegroups.com` (*"Anyone on the web can join"*), attach it under **Testing → Closed testing → Alpha → Testers**, and enable **All countries/regions**.
- [ ] **Two Tester Tiers for Payment Testing:**
  - **Tier 1 — Organic Funnel Testers (~12–14 testers, *not* in License Testing):** They see the real localized price (e.g. `€1,99` / `$1.99`) and experience the authentic free starter + 3-cast trial without accidentally triggering fake test purchases. *(Tell them they do not need to buy anything unless they want to.)*
  - **Tier 2 — Trusted Billing Testers (your Gmail + 3–5 close D&D friends added to *Settings → License testing*):** They get Google Play's **$0.00 `"Test card, always approves"`** so they can test full checkout, `Restore Purchase`, and all 3 Web unlock codes for free.

---

## 3. Tester Recruitment Breakdown (Target: 18–20 Real Devices)

| Source | Target Count | Why This Cohort Matters |
|---|---|---|
| **Your D&D Group, Friends & Family** | 5–7 | High trust; will keep app installed all 18 days; ideal for **Tier 2 ($0.00 Test Card)** billing & 3-code Web tests + real table playtest |
| **Lithuanian TTRPG & Board-Game Communities** *(Discord / Facebook)* | 6–8 | Genuine target audience; tests Lithuanian UI ([`src/i18n/lt.ts`](../../src/i18n/lt.ts)) and Samogitian theme resonance; generates real multi-day roll sessions |
| **Indie Dev Reciprocal Testers** *(`r/AndroidClosedTesting`)* | 5–7 | Fast buffer to guarantee you stay safely above 12 installs across varied Android OEMs (Xiaomi, Oppo, Motorola, older Samsungs) |

Cover at least **3 hardware classes**:
1. **High-refresh flagship** (Pixel 8/9, Galaxy S23/S24 — 120 Hz + HD linear haptics motor)
2. **Mid-range / older budget phone** (3–5 year old Redmi, Galaxy A-series, Motorola — tests WebGL refractive amber shader FPS & coin-vibrator fallback in [`KnockPlugin.java`](../../android/app/src/main/java/lt/zemaitija/kauliukai/KnockPlugin.java))
3. **Small screen & tall/narrow screen** (checks 7-die bottom dock + Early Supporter modal scrolling in [`src/ui/styles.css`](../../src/ui/styles.css))

---

## 4. Structured Playtest Scenarios

### Track A — Motion Casting, Haptics & Physics Feel ([`src/input/motionCastController.ts`](../../src/input/motionCastController.ts))
Have testers perform 10 casts on **Open Table** (*Tuščias Stalas*):
1. **Pickup & False-Positive Check:** Place the phone flat on a table during conversation, then pick it up normally to read the screen. *Pass criterion:* Normal handling doesn't accidentally trigger Shake Mode; a deliberate shake picks up the tray reliably.
2. **Haptic Rattle Quality:** Shake `4d6` gently vs. vigorously; adjust the vibration slider ([`src/ui/hapticsControl.ts`](../../src/ui/hapticsControl.ts)). *Pass criterion:* Pulses feel like crisp wooden knocks rather than a continuous buzz, including on phones without amplitude control.
3. **Flick Cast vs. Forward Pour:** Test both wrist-flicking forward and tilting the phone steeply forward to pour. *Pass criterion:* Release timing matches hand intuition; camera keeps all dice framed.

### Track B — 30-Die Stress, Graphics Modes & Battery
1. **Heavy Pool Stress Test:** Stage `8d6` (*Fireball*) and a `20–30` die mixed pool (`10d6 + 10d8 + 5d20`) with **Baltic Amber** skin in `✦ Best Visuals` mode, then cast on **Dice Tower** and full-power **Trebuchet**.
   - *Watch for:* Main-thread pause before roll playback starts (`simulateFairRollBatch` pre-simulation latency on mid-range CPUs) and frame drops during refractive rendering.
2. **Performance Mode Fallback:** Switch to `⚡ Performance` mode on the lowest-end test phone. *Pass criterion:* Smooth 60 FPS playback and cool phone temperature over a 30-minute session.

### Track C — 3-Cast Trial & $1.99 Conversion UX ([`src/entitlements/entitlementStore.ts`](../../src/entitlements/entitlementStore.ts))
Observe **Tier 1** first-time testers *without* coaching them:
1. Do they discover `☰ Menu` → stages (*Dice Tower*, *Trebuchet*) and craft skins naturally?
2. Do they understand from the floating `✦ Preview · 3/3 free trial casts left` pill that exploring skins/stages in 3D is free until they actually roll?
3. After the **3rd trial roll settles** (2.5 s after landing), does reverting to `Antler Bone` + `Open Table` and opening the Early Supporter modal feel fair and smooth, or abrupt?

### Track D — Google Play Billing & 3-Code Web Sync (**Tier 2 License Testers Only**)
Run every payment state in [`BillingPlugin.java`](../../android/app/src/main/java/lt/zemaitija/kauliukai/BillingPlugin.java) and [`workers/license-api/`](../../workers/license-api/src/index.ts):
- [ ] **Declined card:** Pick `"Test card, always declines"` → modal stays locked and shows clean error status without crashing.
- [ ] **Cancelled sheet:** Dismiss Play bottom sheet → shows `"Purchase cancelled."` and lets user retry immediately.
- [ ] **Slow / Pending card:** Pick `"Slow test card, approves after a few minutes"` → shows pending notice; once approved, reopening/restoring unlocks automatically.
- [ ] **Approved purchase + Acknowledgement:** Pick `"Test card, always approves"` → unlocks immediately, restores their last previewed skin/stage, and loads **3 `ZK-XXXX-XXXX-XXXX` Web codes**. *(Verify in Play Console → Order management that the order shows **Acknowledged**, confirming it won't auto-refund at 72h.)*
- [ ] **Cross-Platform Web Redemption:**
  1. Copy **Code #1** to a desktop browser on GitHub Pages → unlocks Web; refresh offline → stays unlocked.
  2. Paste **Code #1** into a second browser / Incognito → rejected as *"already used on another browser"*.
  3. Tap **Load / Refresh 3 Web Codes** on Android → **Code #1** now displays **`Used`** (`Panaudotas`) while Codes #2 and #3 remain **`Unused`** (`Nenaudotas`).
- [ ] **Reinstall & Restore:** Uninstall and reinstall the app on Android → confirm automatic unlock restoration + identical 3 codes returned.

### Track E — Real D&D Session "At-the-Table" Acid Test
Use the app as your primary dice roller during at least **one full 3-hour D&D session**:
- Measure how fast you can switch between `1d20` skill checks, `1d20 + 1d4` Guidance, and multi-die damage rolls mid-combat.
- Check legibility of die faces from arm's length on a lit table (`Light Mode`) vs. candle/dim room (`Dark Mode`).
- Watch tablemates' reactions when firing the **Trebuchet** on a boss roll — note whether sharing one of your **3 Web codes** with a tablemate works effortlessly during the game.

---

## 5. Copy-Paste Templates

### A. Tester Invite Message (English — Friends / D&D / Reddit)
> **Testing my 3D physics D&D dice roller (XIVth-century Baltic craft + Trebuchet + phone-shake haptics) — need 14-day Android testers!**
>
> I built **Žemaičių Kauliukai**, an ad-free 3D rigid-body D&D dice roller with provably fair Web Crypto randomness, phone-as-tray haptic shaking, a wooden hill-fort Dice Tower, and a counterweight Trebuchet.
>
> Google Play requires 12+ real testers to keep the app installed for 14 days before unlocking Production:
> 1. **Join tester Google Group:** `<GOOGLE_GROUP_URL>`
> 2. **Opt in & install on Google Play:** `<PLAY_CLOSED_TEST_OPT_IN_URL>`
> 3. Please roll a few dice (try the Trebuchet!) and **keep it installed for ~17 days** until Production review finishes. Happy to test your app back for 14+ days too!

### B. Tester Invite Message (Lithuanian — LT RPG / Stalo Žaidimų Grupės)
> **Ieškau ~15 Android testuotojų lietuviškam 3D D&D kauliukų metikliui „Žemaičių Kauliukai“ (su trebušetu, pilies bokštu ir vibracija!)**
>
> Sukūriau XIV a. Žemaitijos įkvėptą 3D fizikinę D&D kauliukų programėlę be jokių reklamų: telefonas veikia kaip medinis padėklas (jaučiasi kauliukų barškėjimas rankoje), yra pilies bokštas, trebušetas, gintaro/geležies/kaulo kauliukai ir kriptografinis sąžiningumo įrodymas.
>
> Kad „Google Play“ leistų išleisti programėlę viešai, reikia bent 12 žmonių, kurie ją palaikytų įdiegtą 14 dienų:
> 1. **Prisijunkite prie testuotojų „Google“ grupės:** `<GOOGLE_GROUP_URL>`
> 2. **Patvirtinkite dalyvavimą ir atsisiųskite iš „Google Play“:** `<PLAY_CLOSED_TEST_OPT_IN_URL>`
> 3. Išbandykite kelis metimus ir **neištrinkite programėlės ~17 dienų**, kol „Google“ patvirtins viešą leidimą. Ačiū!

### C. 60-Second Day-7 Tester Feedback Form (Google Forms)
1. **Phone model & Android version** *(short text)*
2. **How did phone-shake motion casting & vibration feel?** *(1–5 scale + optional note: too hard to trigger / just right / triggered by accident)*
3. **How smooth were graphics & rolling animations (especially Dice Tower / Trebuchet)?** *(Smooth in Best Visuals / Needed Performance Mode / Lagged)*
4. **Did 3 free trial casts give you enough time to test the extra skins and stages, and does €1.99 (+ 3 Web codes) feel fair?** *(Easy yes / Fair / Too few trial casts / Too expensive)*
5. **One thing you would tweak, fix, or add before public launch:** *(short text — pick 1–2 answers from here to ship in your Day-7 `v1.0.1` update!)*

### D. Day-15 "Apply for Production" Answers (Play Console)
- **How you recruited & engaged testers:** *"Recruited 18+ tabletop RPG players and Android developers across diverse physical Android devices via a Google Group. Testers used the app in real D&D sessions and standalone physics/UI tests across 14+ days and submitted structured feedback."*
- **How you tested features & quality:** *"Monitored Android Vitals for crashes/ANRs, tested accelerometer motion-casting thresholds, haptic motor fallbacks, 30-die Rapier3D physics & WebGL frame rates in Best Visuals and Performance modes, and verified Google Play Billing purchase/acknowledgement/restore flows via License Testing."*
- **Changes made based on tester feedback:** *"Shipped Closed Testing update v1.0.1 on Day 7 incorporating tester feedback on [insert the 1–2 UI/motion/preset tweaks you made on Day 7] and re-verified stability with active testers."*
