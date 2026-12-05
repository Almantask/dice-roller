import type { Messages } from './en';

/** Lithuanian UI strings. Typed against the English set, so a missing key fails the typecheck. */
export const LT: Messages = {
  'meta.title': 'Žemaičių Kauliukai — fizikinis XIV a. Žemaitijos D&D kauliukų metimas',
  'brand.subtitle': 'Žemaitija · XIV a. šventojo juodojo ąžuolo D&D kauliukų stalas',


  'menu.open': '☰ Meniu',
  'menu.close': '✕ Uždaryti',
  'menu.title': 'Metimo vietos, kauliukų medžiagos ir nustatymai',

  'stage.groupLabel': 'Metimo vieta (T – kita)',
  'stage.buttonTitle': '{name} — {description} · T: kita vieta',
  'stage.historyTitle': 'Mesta: {name}',

  'skin.groupTitle': 'Spustelėkite medžiagą, kad pritaikytumėte pažymėtiems kauliukams (Shift+spustelėjimas – visiems)',
  'skin.buttonTitle': '{name} — Spustelėjimas: pažymėtiems kauliukams · Shift+spustelėjimas: visiems',
  'skin.mixed': '✦ Mišrus rinkinys',
  'skin.mixedTitle': 'Iškart priskirti kiekvienam kauliukų tipui vis kitą žemaitišką medžiagą',

  'graphics.visuals': '✦ Geriausia grafika',
  'graphics.performance': '⚡ Našumas',
  'graphics.groupLabel': 'Grafikos kokybė',
  'graphics.title':
    'Perjungti tarp geriausios grafikos (šviesą laužiantis gintaras, minkšti šešėliai, židinio švytėjimas) ir našumo režimo (be šešėlių, paprastesni šešėliuokliai, mažiau poligonų ir paprastesnės tekstūros, GPU ilsisi, kai niekas nejuda)',
  'theme.toLight': '☀ Šviesus režimas',
  'theme.toDark': '☾ Tamsus režimas',
  'theme.title': 'Perjungti šviesų (saulėta giraitė) ir tamsų (šventasis židinys) režimą',
  'camera.label': 'Vaizdas: {view}',
  'camera.angled': 'kampu',
  'camera.closeup': 'iš arti',
  'camera.overhead': 'iš viršaus',
  'camera.title': 'Keisti kameros kampą',
  'sound.on': 'Garsas: įjungtas',
  'sound.muted': 'Garsas: išjungtas',
  'sound.title': 'Įjungti arba išjungti garso efektus',
  'fairness.button': 'Sąžiningumo įrodymas',
  'fairness.buttonTitle': 'Peržiūrėti CSPRNG sąžiningumą ir paleisti statistinį testą',
  'history.button': 'Metraštis',
  'history.buttonTitle': 'Atverti išsaugotą metimų metraštį',

  'shake.bannerTouch':
    'Purtymo režimas: {container} — braukite pirštu, kad kauliukai barškėtų · Bakstelėkite „{stage}“, kad išbertumėte!',
  'shake.bannerMouse':
    'Purtymo režimas: {container} — smarkiai judinkite pelę, kad kauliukai barškėtų · Spustelėkite „{stage}“ arba paspauskite tarpą, kad išbertumėte!',

  'history.title': 'METIMŲ METRAŠTIS',
  'common.close': 'Uždaryti',
  'history.copyMarkdown': 'Kopijuoti Markdown',
  'history.copied': 'Nukopijuota!',
  'history.clear': 'Išvalyti istoriją',
  'history.empty': 'Metimų dar nėra. Meskite kauliukus ant šventojo ąžuolo stalo ir pradėkite savo metraštį.',
  'history.statCasts': 'Metimai',
  'history.statD20Avg': 'd20 vid.',
  'history.statNat20': 'Nat. 20',
  'history.statNat1': 'Nat. 1',
  'history.proof': 'CSPRNG įrodymas ({digest})',
  'history.loadPool': 'Įkelti rinkinį',
  'history.loadPoolTitle': 'Paruošti tuos pačius kauliukus ir kiekius',
  'history.reroll': 'Mesti vėl',
  'history.rerollTitle': 'Mesti tą patį rinkinį dar kartą',

  'formula.placeholder': 'pvz. 2d8 + 3d6 + 1d4 + 3',
  'formula.ariaLabel': 'Kauliukų formulė',
  'formula.apply': 'Paruošti rinkinį',
  'preset.fireball': '8d6 Ugnies kamuolys',
  'adv.groupTitle': 'd20 metimo režimas',
  'adv.advantage': 'Pranašumas',
  'adv.normal': 'Įprastas',
  'adv.disadvantage': 'Trūkumas',
  'mod.title': 'Pastovus metimo modifikatorius',
  'mod.label': 'Mod. {value}',

  'die.tileTitle': 'Kairysis spustelėjimas: +1 {die} · Dešinysis: −1 {die} · Ratuku keisti kiekį',
  'die.remove': 'Pašalinti {die}',
  'die.add': 'Pridėti {die}',
  'die.partSelected': '{selected}/{total} pažym.',
  'die.allSelected': 'pažymėti',

  'cast.idle': 'MESTI PAŽYMĖTUS',
  'cast.rolling': 'METAMA...',
  'cast.drop': 'IŠBERTI',
  'cast.keys': 'Tarpas / Enter',
  'cast.pour': 'Berti {formula}',
  'cast.empty': 'Pažymėkite arba pridėkite kauliukų',
  'shake.start': 'PAPURTYTI',
  'shake.stop': 'BAIGTI PURTYTI',
  'shake.title': 'Purtymo režimas (klavišas S)',
  'shake.overCapacity': 'Šis indas talpina iki {max} kauliukų — didesnius rinkinius meskite',

  'dock.selectAll': 'Pažymėti visus',
  'dock.selectAllTitle': 'Pažymėti visus paruoštus kauliukus (Ctrl+A)',
  'dock.gatherHtml': 'Surinkti<span class="wide-label"> atgal</span>',
  'dock.gatherTitle': 'Surinkti kauliukus nuo stalo atgal',
  'dock.clearHtml': 'Išvalyti<span class="wide-label"> rinkinį</span>',
  'dock.clearTitle': 'Visų kauliukų kiekius nustatyti į nulį',
  'dock.optionsOpen': 'Formulė ▾',
  'dock.optionsClosed': 'Formulė ▴',
  'dock.optionsTitle': 'Formulė, šablonai, pranašumas ir modifikatorius',
  'hint.keysHtml':
    'Viršuje pasirinkite kauliukų kiekius · <kbd>Spustelėjimas</kbd> pažymėti · <kbd>Ctrl+spustelėjimas</kbd> pažymėti kelis · <kbd>Tempimas ir mostas</kbd> mesti pele · <kbd>S</kbd> purtymas · <kbd>T</kbd> kita vieta · <kbd>Ratukas</kbd> priartinimas',
  'hint.touchHtml':
    '<kbd>Bakstelėjimas</kbd> pažymėti · <kbd>Laikymas</kbd> pažymėti kelis · <kbd>Tempimas ir mostas</kbd> mesti · <kbd>Suspaudimas</kbd> priartinti',

  'motionHint.enable': '📳 Bakstelėkite ir meskite judindami telefoną',
  'motionHint.idle': '📳 Papurtykite telefoną, kad paimtumėte padėklą',
  'motionHint.gather': '📳 Papurtykite, kad surinktumėte kauliukus atgal į padėklą',
  'motionHint.shaking': '🎲 Barškinkite kauliukus · mostelėkite link stalo, kad mestumėte · palenkite į priekį, kad išbertumėte',

  'result.total': 'Iš viso',
  'result.nat20': '✦ PERKŪNO KIRTIS · NATŪRALUS 20 ✦',
  'result.nat1': '❖ VĖLIŲ ŠEŠĖLIS · NATŪRALUS 1 ❖',
  'result.mod': 'Mod.: {value}',
  'd100.tensDie': '(dešimčių kauliukas)',
  'd100.unitsFace': '(sienelė {face})',
  'method.cast': 'metimas',
  'method.shaken': 'papurtymas',
  'method.thrown': 'sviedimas',

  'audit.title': 'Įrodomai atsitiktinė ir neapgaunama fizikos architektūra',
  'audit.body1Html':
    'Kiekvienas metimas tikslines sienelių reikšmes ima tik iš <code>window.crypto.getRandomValues()</code>, naudodamas atmetimo atranką (jokio 2<sup>32</sup> moduliaus poslinkio). 120 Hz foninė Rapier3D simuliacija apskaičiuoja tikrą standžiojo kūno trajektoriją, atmeta ant briaunos įstrigusias padėtis netraukdama iš naujo jau užfiksuotų atsitiktinių tikslų ir pradinio laisvojo skrydžio metu konjuguoja kiekvieną izoedrinį daugiasienį jo tikslia sukimų simetrijos grupe (<em>SO(3)</em>, det = +1), o paskui standžiai ją užfiksuoja visiems atšokimams.',
  'audit.body2Html':
    'Švelnūs numetimai be greičio, scenarijais valdomos pelės makrokomandos ir susidūrimai su jau nurimusiais kauliukais ant stalo <strong>neturi jokios statistinės įtakos</strong> metimų rezultatams.',
  'audit.run': 'Paleisti 140 000 metimų chi kvadrato savitikrą',
  'audit.prompt': 'Spustelėkite viršuje, kad patikrintumėte Web Crypto tolygumą kauliukams d4, d6, d8, d10, d12, d20 ir d100.',
  'audit.header': 'Atlikta 7 × {perDie} = {total} Web Crypto CSPRNG ėmimų:',
  'audit.row': '{die} | ll={df} | χ²={chi} | didž. sienelės nuokr.={dev}% | TINKA',
  'audit.footer': 'Baigta per {ms} ms — jokio moduliaus poslinkio, kriptografiškai tolygu.',

  'md.title': 'Žemaičių Kauliukai — Metimų metraštis',
  'md.colTime': 'Laikas',
  'md.colMethod': 'Būdas',
  'md.colFormula': 'Formulė',
  'md.colBreakdown': 'Išskaidymas',
  'md.colTotal': 'Iš viso',
  'md.colDigest': 'CSPRNG santrauka',
};

/**
 * Lithuanian descriptions of the rolling stages, by stage id. Stage and skin names use their
 * `balticName`; a stage missing here falls back to its English description.
 */
export const LT_STAGE_DESCRIPTIONS: Record<string, string> = {
  'oak-table': 'Meskite kauliukus per šventojo juodojo ąžuolo stalą iš raižytos geldos.',
  'dice-tower':
    'Įmeskite kauliukus į piliakalnio sargybos bokštą ir stebėkite, kaip jie rieda per ąžuolines groteles į kiemą.',
  'rolling-bowl':
    'Paleiskite kauliukus aplink tekinto klevo dubens kraštą ir stebėkite, kaip jie spirale nusileidžia ant raižytos saulės.',
  'open-table':
    'Papurtykite kauliukus rankiniame padėkle ir svieskite juos ilgu tuščiu stalu; kamera seka kiekvieną kauliuką.',
};
