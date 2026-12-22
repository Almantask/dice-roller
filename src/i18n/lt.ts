import type { Messages } from './en';

/** Lithuanian UI strings. Typed against the English set, so a missing key fails the typecheck. */
export const LT: Messages = {
  'meta.title': 'Žemaičių Kauliukai — fizikinis XIV a. Žemaitijos D&D kauliukų metimas',
  'brand.subtitle': 'Žemaitija · XIV a. šventojo juodojo ąžuolo D&D kauliukų stalas',


  'menu.open': '☰ Meniu',
  'menu.close': '✕ Uždaryti',
  'menu.title': 'Metimo vietos, kauliukų medžiagos ir nustatymai',
  'settings.open': '⚙ Nustatymai',
  'settings.title': 'Kauliukų medžiaga, grafika, garsas ir kalba',
  'settings.stage': 'Metimo vieta',
  'settings.dice': 'Kauliukų medžiaga',
  'settings.display': 'Grafika',
  'settings.other': 'Garsas ir kita',

  'stage.groupLabel': 'Metimo vieta (T – kita)',
  'stage.buttonTitle': '{name} — {description} · T: kita vieta',
  'stage.historyTitle': 'Mesta: {name}',

  'skin.groupTitle': 'Spustelėkite medžiagą, kad pritaikytumėte ją visiems kauliukams',
  'skin.buttonTitle': '{name} — Spustelėkite, kad pritaikytumėte visiems kauliukams',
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
  'privacy.button': 'Privatumas',
  'privacy.buttonTitle': 'Skaityti privatumo politiką',
  'history.button': 'Metraštis',
  'history.buttonTitle': 'Atverti išsaugotą metimų metraštį',

  'shake.bannerTouch':
    'Purtymo režimas: {container} — braukite pirštu, kad kauliukai barškėtų · Bakstelėkite „{stage}“, kad išbertumėte!',
  'shake.bannerMouse':
    'Purtymo režimas: {container} — smarkiai judinkite pelę, kad kauliukai barškėtų · Spustelėkite „{stage}“ arba paspauskite tarpą, kad išbertumėte!',

  'hands.bannerTouch': 'Iš Saujos — palieskite rankas, pabarškinkite kauliukus pirštu, tada brūkštelėkite stalo link ir paleiskite · arba papurtykite telefoną',
  'hands.bannerMouse': 'Iš Saujos — laikykite pelės mygtuką ant rankų, pabarškinkite, tada mostelėkite stalo link ir paleiskite · Tarpas meta iškart',
  'contraption.bannerTouch': 'Grandininė Reakcija — bakstelėkite žalvarinį rutulį bėgelio viršuje, kad paleistumėte mechanizmą',
  'contraption.bannerMouse': 'Grandininė Reakcija — spustelėkite žalvarinį rutulį bėgelio viršuje, kad paleistumėte mechanizmą · Tinka ir tarpas',
  'launcher.bannerTouch': 'Trebušetas — palieskite svaidyklės krepšį su kauliukais, patraukite jį atgal ir paleiskite, kad iššautumėte',
  'launcher.bannerMouse':
    'Trebušetas — nutempkite svaidyklės krepšį su kauliukais atgal ir paleiskite, kad iššautumėte · Tarpas iššauna vidutiniu šūviu',
  'starmap.bannerTouch': 'Žvaigždžių Svaidyklė — patraukite žalvarines rogutes atgal, patraukite į šoną nusitaikyti ir paleiskite',
  'starmap.bannerMouse':
    'Žvaigždžių Svaidyklė — patraukite žalvarines rogutes atgal, patraukite į šoną nusitaikyti ir paleiskite · Tarpas iššauna vidutiniu šūviu',
  'slingshot.bannerTouch': 'Laidynė — patraukite odinį krepšelį į bet kurią pusę ir paleiskite, kad iššautumėte',
  'slingshot.bannerMouse':
    'Laidynė — patraukite odinį krepšelį į bet kurią pusę ir paleiskite, kad iššautumėte · Tarpas iššauna vidutiniu šūviu',
  'pinball.bannerTouch': 'Pinbolas — patraukite žalvarinį stūmoklį atgal pasirinkta jėga ir paleiskite, kad iššautumėte',
  'pinball.bannerMouse':
    'Pinbolas — patraukite žalvarinį stūmoklį atgal pasirinkta jėga ir paleiskite, kad iššautumėte · Tarpas iššauna vidutiniu šūviu',
  'cannon.bannerTouch': 'Patranka — palieskite patranką, patraukite ją atgal, kad pakeltumėte vamzdį, į šoną – nusitaikyti, ir paleiskite, kad uždegtumėte dagtį',
  'cannon.bannerMouse':
    'Patranka — nutempkite patranką atgal, kad pakeltumėte vamzdį, į šoną – nusitaikyti, ir paleiskite, kad uždegtumėte dagtį · Tarpas iššauna vidutiniu šūviu',

  'history.title': 'METIMŲ METRAŠTIS',
  'common.close': 'Uždaryti',
  'common.rotatePortrait': 'Pasukite telefoną vertikaliai, kad galėtumėte mesti toliau.',
  'history.copyMarkdown': 'Kopijuoti Markdown',
  'history.copied': 'Nukopijuota!',
  'history.clear': 'Išvalyti istoriją',
  'history.empty': 'Metimų dar nėra. Meskite kauliukus ant šventojo ąžuolo stalo ir pradėkite savo metraštį.',
  'history.statCasts': 'Metimai',
  'history.statD20Avg': 'd20 vid.',
  'history.loadPool': 'Įkelti rinkinį',
  'history.loadPoolTitle': 'Paruošti tuos pačius kauliukus ir kiekius',
  'history.reroll': 'Mesti vėl',
  'history.rerollTitle': 'Mesti tą patį rinkinį dar kartą',

  'formula.placeholder': 'pvz. 2d8 + 3d6 + 1d4',
  'formula.ariaLabel': 'Kauliukų formulė',
  'formula.apply': 'Paruošti rinkinį',
  'preset.guidance': '1d20+1d4 Vedimas',
  'preset.fireball': '8d6 Ugnies kamuolys',

  'die.tileTitle': 'Spustelėkite: +1 {die} · Dešinysis: −1 {die}',
  'die.remove': 'Pašalinti {die}',
  'die.add': 'Pridėti {die}',

  'cast.idle': 'MESTI VISUS',
  'cast.rolling': 'METAMA...',
  'cast.drop': 'IŠBERTI',
  'cast.keys': 'Tarpas / Enter',
  'cast.pour': 'Berti {formula}',
  'cast.empty': 'Pridėkite kauliukų',
  'shake.start': 'PAPURTYTI',
  'shake.stop': 'BAIGTI PURTYTI',
  'shake.title': 'Purtymo režimas (klavišas S)',
  'shake.overCapacity': 'Šis indas talpina iki {max} kauliukų — didesnius rinkinius meskite',

  'dock.gatherHtml': 'Surinkti<span class="wide-label"> atgal</span>',
  'dock.gatherTitle': 'Surinkti kauliukus nuo stalo atgal',
  'dock.clearHtml': 'Išvalyti<span class="wide-label"> rinkinį</span>',
  'dock.clearTitle': 'Visų kauliukų kiekius nustatyti į nulį',
  'dock.optionsOpen': 'Formulė ▾',
  'dock.optionsClosed': 'Formulė ▴',
  'dock.optionsTitle': 'Formulė ir šablonai',

  'motionHint.enable': '📳 Bakstelėkite ir meskite judindami telefoną',
  'motionHint.idle': '📳 Papurtykite telefoną, kad paimtumėte padėklą',
  'motionHint.gather': '📳 Papurtykite, kad surinktumėte kauliukus atgal į padėklą',
  'motionHint.shaking': '🎲 Barškinkite kauliukus · mostelėkite link stalo, kad mestumėte · palenkite į priekį, kad išbertumėte',

  'result.total': 'Iš viso',
  'd100.tensDie': '(dešimčių kauliukas)',
  'd100.unitsFace': '(sienelė {face})',
  'method.cast': 'metimas',
  'method.shaken': 'papurtymas',
  'method.thrown': 'sviedimas',
  'method.launched': 'iššauta',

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

  'supporter.ctaLocked': '✦ Ankstyvojo rėmėjo rinkinys — {price}',
  'supporter.ctaUnlockedNative': '✦ Rėmėjas · 3 naršyklės kodai',
  'supporter.ctaUnlockedWeb': '✦ Ankstyvojo rėmėjo rinkinys aktyvus',
  'supporter.ctaTitle': 'Atrakinti visas žemaitiškas medžiagas, metimo vietas ir 3 naršyklės kodus',
  'supporter.trialPill': '✦ Peržiūra · liko {left}/{total} bandomieji metimai · Atrakinti ({price})',
  'supporter.title': 'Ankstyvojo rėmėjo rinkinys',
  'supporter.subtitle': 'Vienkartinis atrakinimas · Jokių reklamų · Jokių prenumeratų',
  'supporter.trialEndedNotice':
    'Išnaudojote visus {total} nemokamus bandomuosius metimus. Atrakinkite ankstyvojo rėmėjo rinkinį, kad galėtumėte neribotai mesti visomis medžiagomis ir įrenginiais.',
  'supporter.perkSkins':
    'Visos 8 žemaitiškos medžiagos (Baltijos gintaras, karališkasis gintaras, sidabras, pelkių geležis, šventasis ąžuolas, žalčio akmuo, dažytas ragas, briedžio ragas) ir mišrus rinkinys',
  'supporter.perkStages':
    'Visos 3D fizikinės metimo vietos (pilies bokštas, trebušetas, pinbolas, mechanizmai, kambariai, takai ir visi platformos stalai)',
  'supporter.perkCodes':
    'Pridedami 3 vienkartiniai naršyklės atrakinimo kodai jūsų kompiuteriui ar D&D bendražygiams',
  'supporter.buyBtn': 'Atrakinti viską — {price}',
  'supporter.buying': 'Atveriama „Google Play“…',
  'supporter.restoreBtn': 'Atkurti pirkimą',
  'supporter.restoring': 'Tikrinama „Google Play“…',
  'supporter.statusPending': 'Mokėjimas „Google Play“ dar vykdomas. Patvirtinus bus atrakinta automatiškai.',
  'supporter.statusCancelled': 'Pirkimas atšauktas.',
  'supporter.statusUnavailable':
    'Šioje versijoje „Google Play“ atsiskaitymas nepasiekiamas. Norėdami įsigyti, įdiekite iš „Google Play“.',
  'supporter.statusError': 'Nepavyko užbaigti „Google Play“ užklausos. Bandykite dar kartą.',
  'supporter.statusRestoreNone': 'Šioje „Google“ paskyroje ankstesnio rėmėjo pirkimo nerasta.',
  'supporter.statusRestored': 'Pirkimas atkurtas — viskas atrakinta!',
  'supporter.unlockedBadge': '✦ Ankstyvojo rėmėjo rinkinys atrakintas — ačiū už paramą!',
  'supporter.codesHeading': 'Jūsų 3 naršyklės atrakinimo kodai',
  'supporter.codesHint':
    'Įveskite bet kurį iš šių kodų internetinėje versijoje, kad visam laikui atrakintumėte naršyklę sau ar D&D draugui (1 kodas — 1 naršyklei).',
  'supporter.codeUnused': 'Nenaudotas',
  'supporter.codeRedeemed': 'Panaudotas',
  'supporter.codeCopy': 'Kopijuoti',
  'supporter.codeCopied': 'Nukopijuota!',
  'supporter.codesRefresh': 'Įkelti / atnaujinti 3 kodus',
  'supporter.codesLoading': 'Įkeliami naršyklės kodai…',
  'supporter.codesOfflineHint':
    'Prisijunkite prie interneto ir bakstelėkite viršuje, kad gautumėte savo 3 naršyklės kodus.',
  'supporter.webRedeemHeading': 'Aktyvuoti naršyklės atrakinimo kodą',
  'supporter.webRedeemHint':
    'Įsigijote ankstyvojo rėmėjo rinkinį „Google Play“? Įveskite vieną iš savo 3 kodų ir atrakinkite šią naršyklę visam laikui.',
  'supporter.webCodePlaceholder': 'ZK-XXXX-XXXX-XXXX',
  'supporter.webCodeAria': 'Naršyklės atrakinimo kodas',
  'supporter.webActivateBtn': 'Aktyvuoti kodą',
  'supporter.webActivating': 'Tikrinama…',
  'supporter.webErrFormat': 'Įveskite tinkamą 12 simbolių kodą (pvz., ZK-XXXX-XXXX-XXXX).',
  'supporter.webErrInvalid': 'Kodas neatpažintas. Patikrinkite, ar nėra klaidų, ir bandykite vėl.',
  'supporter.webErrUsed': 'Šis kodas jau panaudotas kitoje naršyklėje.',
  'supporter.webErrUnconfigured': 'Kodų patikros paslauga dar nepasiekiama. Bandykite vėliau.',
  'supporter.webErrNetwork': 'Tinklo klaida tikrinant kodą. Patikrinkite ryšį ir bandykite vėl.',
  'supporter.webSuccess': 'Kodas aktyvuotas — visos medžiagos ir metimo vietos atrakintos!',
  'supporter.webPlayHeading': 'Įsigykite ankstyvojo rėmėjo rinkinį ({price})',
  'supporter.webPlayBody':
    'Įsigykite vieną kartą „Android“ programėlėje per „Google Play“ ir gaukite metimą judinant telefoną bei 3 naršyklės atrakinimo kodus.',
  'supporter.webPlayBtn': 'Gauti iš „Google Play“ — {price}',
  'supporter.webActivatedCode': 'Aktyvuotas naršyklės kodas: {code}',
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
  trebuchet:
    'Patraukite trebušeto svaidyklės krepšį su kauliukais atgal ir paleiskite – kauliukai išskris aukštai ir nukris į aptvertą lauką.',
  pinball:
    'Patraukite spyruoklinį pinbolo stūmoklį norima jėga ir paleiskite – kauliukai šaus į viršų per arką ir atšokdami nuo gintarinių buferių nuriedės žemyn.',
  'cupped-hands':
    'Paimkite sudėtas saujas, pabarškinkite kauliukus pele, pirštu arba purtydami telefoną ir mostelėkite pirmyn – jie išbyrės ilgu lininiu audeklu dengtu stalu.',
  'slingshot':
    'Patraukite ant sukiojamo stovo stovinčios ąžuolinės laidynės odinį krepšelį į bet kurią pusę ir paleiskite – šakė atsisuks ir kauliukai nuskries toli per platų smėlėtą kiemą, apjuostą lininėmis užuolaidomis.',
  'garden-path':
    'Kauliukai nukrenta į šaltinį ant terasinio daržo kalnelio ir rieda per penkias terasas vingiuojančiu upeliu, krisdami per kriokliukus pro moliūgus, kopūstus ir po lieptu į pintą derliaus krepšį.',
  'kraken':
    'Kauliukai užkraunami ant laivo, kurį blaško audros bangos: jie nuslysta nuo laivagalio į sūkurį, kuris juos apsuka ir išspjauna ant kapitono jūrlapio.',
  'gravity-slingshot':
    'Patraukite žalvarines rogutes ant astronomo žvaigždžių stalo ir paleiskite: kauliukai čiuožia žvaigždėlapiu, apskrieja Saulę, Mėnulį ar Aušrinę jų traukos pagauti ir nusileidžia aksominėje aikštelėje.',
  'unlit-room':
    'Įmeskite kauliukus pro tamsaus kambario stogą, kuriame klaidžioja trauka: ji sviedžia juos į visas keturias sienas ir į lubas pro lėtai besisukančias lentas, kol apačia vėl tampa apačia ir jie nurimsta ant grindų.',
  'chain-reaction':
    'Bakstelėkite žalvarinį rutulį ir paleiskite mechanizmą: rutulys nurieda bėgeliu, palenkia sūpuokles, nuverčia domino eilę ir užkabina svirtį, kuri atveria piltuvo dugną, o bėganti juosta nuneša kauliukus į vėduoklės pavidalo latakus ir ant gelumbės.',
  cannon:
    'Užtaisykite kauliukus į geležinės bombardos žiotis, patraukite ją atgal, kad pakeltumėte ir stipriau užtaisytumėte, pasukite nusitaikyti ir paleiskite: dagtis sušnypščia, patranka trenkia, o kauliukai lanku nuskrieja į aptvertą kiemą.',
};
