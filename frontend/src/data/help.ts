/**
 * Help links: every help link of the panel goes through this module. German opens the guide
 * on alles-automatisch.de, every other language the English guide in the repository (docs/guide). Keys are the anchor
 * contract shared with the German pages; `test/help-links.test.ts` checks that each one is used, that every German
 * URL lives under /lernen/ and that every English anchor exists on its page in docs/guide.
 */
import { currentLanguage, type Lang } from "../i18n";

const DE_BASE = "https://alles-automatisch.de/lernen/art-frame-studio";
const EN_BASE = "https://github.com/dnlbbrg/art-frame-studio";

/** German page of a topic: the part after `art-frame-studio-`, empty for the overview page. */
export type HelpPage = "" | "einrichten" | "fehlerbehebung" | "wand-rahmen" | "bibliothek" | "bildstudio" | "bilder-senden" | "diashows" | "akku-abrufe" | "automationen";

/** English page of a topic: a file in docs/guide without `.md`, empty for the repository page. */
export type GuidePage = "" | "setup" | "troubleshooting" | "wall-and-frames" | "library" | "image-studio" | "sending" | "slideshows" | "battery-and-requests" | "automations";

/** key: [German page, German anchor, English page, English anchor] */
export const HELP = {
  "help.home": ["", "", "", ""],
  "help.setup.install": ["einrichten", "schritt-1-art-frame-studio-installieren", "setup", "step-1-install-art-frame-studio"],
  "help.setup.token": ["einrichten", "schritt-2-token-und-secret-aus-der-switchbot-app-holen", "setup", "step-2-get-token-and-secret-from-the-switchbot-app"],
  "help.setup.share": ["einrichten", "tagesanteil-an-abrufen", "setup", "daily-share-of-requests"],
  "help.setup.frames": ["einrichten", "gefundene-rahmen", "setup", "step-3-frames-found"],
  "help.setup.noFrames": ["einrichten", "kein-rahmen-gefunden", "setup", "no-frame-found"],
  "help.setup.appAccount": ["einrichten", "was-das-app-konto-freischaltet", "setup", "step-4-what-the-app-account-unlocks"],
  "help.setup.withoutApp": ["einrichten", "ohne-app-konto", "setup", "without-an-app-account"],
  "help.setup.twoFactor": ["einrichten", "zwei-faktor-anmeldung", "setup", "two-factor-sign-in"],
  "help.onboarding": ["einrichten", "schritt-5-erste-einrichtung-im-panel", "setup", "step-5-first-run-in-the-panel"],
  "help.onboarding.frames": ["einrichten", "rahmen-benennen-und-ausrichten", "setup", "name-and-orient-the-frames"],
  "help.onboarding.walls": ["einrichten", "waende-anlegen", "setup", "create-walls"],
  "help.onboarding.firstImage": ["einrichten", "das-erste-bild", "setup", "the-first-image"],
  "help.onboarding.schedule": ["einrichten", "die-erste-diashow", "setup", "the-first-slideshow"],
  "help.options.app": ["einrichten", "app-konto-wechseln-oder-trennen", "setup", "change-or-disconnect-the-app-account"],
  "help.options.reconfigure": ["einrichten", "token-und-secret-erneuern", "setup", "renew-token-and-secret"],
  "help.options.reauthApp": ["einrichten", "neu-anmelden-beim-app-konto", "setup", "sign-in-to-the-app-account-again"],
  "help.roles": ["einrichten", "wer-was-darf-admin-und-andere-nutzer", "setup", "who-may-do-what-admins-and-other-users"],
  "help.error.invalidAuth": ["fehlerbehebung", "token-oder-secret-wird-nicht-angenommen", "troubleshooting", "token-or-secret-is-not-accepted"],
  "help.error.clockSkew": ["fehlerbehebung", "die-uhr-von-home-assistant-geht-falsch", "troubleshooting", "the-home-assistant-clock-is-wrong"],
  "help.error.cannotConnect": ["fehlerbehebung", "switchbot-cloud-nicht-erreichbar", "troubleshooting", "switchbot-cloud-not-reachable"],
  "help.error.rateLimited": ["fehlerbehebung", "tageslimit-beim-einrichten-erreicht", "troubleshooting", "daily-limit-reached-during-setup"],
  "help.error.noFrames": ["fehlerbehebung", "die-cloud-meldet-keinen-rahmen", "troubleshooting", "the-cloud-reports-no-frame"],
  "help.error.appAuth": ["fehlerbehebung", "app-konto-laesst-sich-nicht-verbinden", "troubleshooting", "the-app-account-cannot-be-connected"],
  "help.error.appLoginExpired": ["fehlerbehebung", "app-anmeldung-abgelaufen", "troubleshooting", "app-sign-in-expired"],
  "help.error.unknown": ["fehlerbehebung", "etwas-unerwartetes-ist-passiert", "troubleshooting", "something-unexpected-happened"],
  "help.send.notShown": ["fehlerbehebung", "bild-gesendet-aber-nicht-angezeigt", "troubleshooting", "image-sent-but-not-shown"],
  "help.send.unconfirmed": ["fehlerbehebung", "nicht-bestaetigt", "troubleshooting", "not-confirmed"],
  "help.send.replaced": ["fehlerbehebung", "ersetzt-durch-ein-anderes-bild", "troubleshooting", "replaced-by-another-image"],
  "help.send.expired": ["fehlerbehebung", "nicht-angekommen-nach-30-minuten", "troubleshooting", "not-delivered-after-30-minutes"],
  "help.repair.frameFull": ["fehlerbehebung", "rahmen-voll-oder-fehler-402-und-7301", "troubleshooting", "frame-full-or-error-402-and-7301"],
  "help.send.tooLarge": ["fehlerbehebung", "bild-zu-gross-fuer-den-rahmen", "troubleshooting", "picture-too-large-for-the-frame"],
  "help.frame.gen1Rotation": ["fehlerbehebung", "upload-auf-gen-1-fehlt-in-der-diashow", "troubleshooting", "upload-on-gen-1-missing-from-the-slideshow"],
  "help.frame.upsideDown": ["fehlerbehebung", "bild-steht-auf-dem-kopf-oder-ist-gedreht", "troubleshooting", "picture-upside-down-or-turned"],
  "help.frame.offline": ["fehlerbehebung", "rahmen-ist-offline", "troubleshooting", "frame-is-offline"],
  "help.library.heicError": ["fehlerbehebung", "heic-wird-abgelehnt", "troubleshooting", "heic-is-refused"],
  "help.library.tooLarge": ["fehlerbehebung", "datei-zu-gross-oder-zu-viele-megapixel", "troubleshooting", "file-too-large-or-too-many-megapixels"],
  "help.repair.storageLow": ["fehlerbehebung", "kein-platz-auf-dem-server", "troubleshooting", "no-space-on-the-server"],
  "help.repair.libraryLarge": ["fehlerbehebung", "bibliothek-macht-backups-gross", "troubleshooting", "the-library-makes-backups-large"],
  "help.library.protected": ["fehlerbehebung", "bild-laesst-sich-nicht-in-den-papierkorb-legen", "troubleshooting", "an-image-cannot-be-moved-to-the-trash"],
  "help.library.mediaSource": ["fehlerbehebung", "medienquelle-liefert-keine-bilder", "troubleshooting", "a-media-source-delivers-no-images"],
  "help.library.frameSyncFails": ["fehlerbehebung", "bilder-von-den-rahmen-werden-nicht-gesichert", "troubleshooting", "pictures-from-the-frames-are-not-saved"],
  "help.repair.libraryRetained": ["fehlerbehebung", "bibliothek-nach-dem-entfernen-noch-da", "troubleshooting", "the-library-is-still-there-after-removal"],
  "help.repair.budgetExhausted": ["fehlerbehebung", "abrufbudget-aufgebraucht", "troubleshooting", "request-budget-used-up"],
  "help.schedules.saveFails": ["fehlerbehebung", "diashow-laesst-sich-nicht-speichern", "troubleshooting", "a-slideshow-cannot-be-saved"],
  "help.repair.rotationNeverRuns": ["fehlerbehebung", "diashow-wechselt-nie", "troubleshooting", "a-slideshow-never-changes"],
  "help.schedules.paused": ["fehlerbehebung", "diashow-pausiert", "troubleshooting", "a-slideshow-is-paused"],
  "help.repair.quietHoursWidened": ["fehlerbehebung", "ruhezeiten-gelten-fuer-mehrere-diashows", "troubleshooting", "quiet-hours-now-apply-to-several-slideshows"],
  "help.repair.deprecatedQuietHours": ["fehlerbehebung", "veraltete-felder-fuer-ruhezeiten", "troubleshooting", "deprecated-quiet-hours-fields"],
  "help.limits": ["fehlerbehebung", "was-die-integration-nicht-kann", "troubleshooting", "what-the-integration-cannot-do"],
  "help.repairs": ["fehlerbehebung", "meldungen-unter-reparaturen", "troubleshooting", "notices-under-repairs"],
  "help.wall": ["wand-rahmen", "die-wand", "wall-and-frames", "the-wall"],
  "help.wall.places": ["wand-rahmen", "waende-und-die-uebersicht", "wall-and-frames", "places-and-the-overview"],
  "help.wall.edit": ["wand-rahmen", "wand-bearbeiten", "wall-and-frames", "edit-the-wall"],
  "help.wall.background": ["wand-rahmen", "hintergrund-und-eigenes-wandfoto", "wall-and-frames", "background-and-your-own-wall-photo"],
  "help.wall.send": ["wand-rahmen", "bild-von-der-wand-aus-senden", "wall-and-frames", "send-an-image-from-the-wall"],
  "help.frames": ["wand-rahmen", "die-rahmenliste", "wall-and-frames", "the-frames-list"],
  "help.frames.states": ["wand-rahmen", "was-die-zustaende-bedeuten", "wall-and-frames", "what-the-states-mean"],
  "help.frames.rooms": ["wand-rahmen", "raeume-aus-home-assistant", "wall-and-frames", "rooms-from-home-assistant"],
  "help.frame.detail": ["wand-rahmen", "ein-rahmen-im-detail", "wall-and-frames", "a-frame-in-detail"],
  "help.frame.more": ["wand-rahmen", "das-menue-mehr", "wall-and-frames", "the-more-menu"],
  "help.frame.album": ["wand-rahmen", "auf-dem-rahmen-das-album", "wall-and-frames", "on-the-frame-the-album"],
  "help.frame.history": ["wand-rahmen", "verlauf", "wall-and-frames", "history"],
  "help.frame.orientation": ["wand-rahmen", "ausrichtung-und-montage", "wall-and-frames", "orientation-and-mounting"],
  "help.frame.size": ["wand-rahmen", "groesse-rahmenfarbe-und-passepartout", "wall-and-frames", "size-frame-colour-and-mat"],
  "help.frame.settings": ["wand-rahmen", "rahmeneinstellungen", "wall-and-frames", "frame-settings"],
  "help.frame.deviceData": ["wand-rahmen", "geraetedaten", "wall-and-frames", "device-data"],
  "help.library.upload": ["bibliothek", "bilder-hochladen", "library", "upload-images"],
  "help.library.formats": ["bibliothek", "dateiformate-und-grenzen", "library", "file-formats-and-limits"],
  "help.library.heic": ["bibliothek", "heic-vom-iphone", "library", "heic-from-the-iphone"],
  "help.library.duplicates": ["bibliothek", "was-passiert-bei-doppelten-bildern", "library", "duplicate-images"],
  "help.library.tidy": ["bibliothek", "bibliothek-aufraeumen", "library", "tidy-the-library"],
  "help.library.disk": ["bibliothek", "speicherplatz-auf-dem-server", "library", "storage-on-the-server"],
  "help.library.albums": ["bibliothek", "alben", "library", "albums"],
  "help.library.search": ["bibliothek", "suchen-sortieren-filtern", "library", "search-sort-filter"],
  "help.library.selection": ["bibliothek", "auswaehlen-und-mehrere-bilder", "library", "select-several-images"],
  "help.library.import": ["bibliothek", "aus-den-medien-von-home-assistant-importieren", "library", "import-from-home-assistant-media"],
  "help.library.frameSync": ["bibliothek", "bilder-von-den-rahmen-sichern", "library", "save-the-pictures-from-the-frames"],
  "help.library.trash": ["bibliothek", "papierkorb", "library", "trash"],
  "help.library.download": ["bibliothek", "herunterladen-und-zip", "library", "download-and-zip"],
  "help.library.mediaBrowser": ["bibliothek", "die-bibliothek-im-medienbrowser", "library", "the-library-in-the-media-browser"],
  "help.library.backup": ["bibliothek", "bibliothek-und-backup", "library", "library-and-backup"],
  "help.editor": ["bildstudio", "bildstudio-oeffnen", "image-studio", "open-the-image-studio"],
  "help.editor.crop": ["bildstudio", "zuschnitt", "image-studio", "crop"],
  "help.editor.straighten": ["bildstudio", "begradigen-und-perspektive", "image-studio", "straighten-and-perspective"],
  "help.editor.resolution": ["bildstudio", "zoom-position-und-aufloesung", "image-studio", "zoom-position-and-resolution"],
  "help.editor.fit": ["bildstudio", "fuellen-oder-einpassen", "image-studio", "fill-or-fit-in"],
  "help.editor.tone": ["bildstudio", "licht-und-farbe", "image-studio", "light-and-colour"],
  "help.editor.border": ["bildstudio", "rand", "image-studio", "border"],
  "help.editor.shortcuts": ["bildstudio", "tastenkuerzel", "image-studio", "keyboard-shortcuts"],
  "help.send": ["bilder-senden", "das-senden-fenster", "sending", "the-send-window"],
  "help.send.temporary": ["bilder-senden", "nur-voruebergehend", "sending", "only-for-a-while"],
  "help.send.phases": ["bilder-senden", "die-phasen-eines-auftrags", "sending", "the-phases-of-a-job"],
  "help.send.confirm": ["bilder-senden", "wie-die-bestaetigung-funktioniert", "sending", "how-confirmation-works"],
  "help.frame.mayLag": ["bilder-senden", "angezeigt-ersetzt-nicht-bestaetigt", "sending", "showing-replaced-not-confirmed"],
  "help.send.timing": ["bilder-senden", "wie-lange-ein-bildwechsel-dauert", "sending", "how-long-an-image-change-takes"],
  "help.send.cancel": ["bilder-senden", "abbrechen-und-ablauf-nach-30-minuten", "sending", "cancel-and-expiry-after-30-minutes"],
  "help.frame.full": ["bilder-senden", "rahmen-voll-zehn-bilder-und-platz-schaffen", "sending", "frame-full-ten-images-and-making-room"],
  "help.frame.deleteOldest": ["bilder-senden", "aeltestes-bild-vom-rahmen-loeschen", "sending", "delete-the-oldest-image-from-the-frame"],
  "help.frame.slideshow": ["bilder-senden", "die-eigene-diashow-des-rahmens", "sending", "the-frames-slideshow"],
  "help.frame.nextPrevious": ["bilder-senden", "vor-und-zurueck-auf-dem-rahmen", "sending", "next-and-previous-on-the-frame"],
  "help.activity": ["bilder-senden", "aktivitaet", "sending", "activity"],
  "help.schedules": ["diashows", "was-eine-diashow-macht", "slideshows", "what-a-slideshow-does"],
  "help.schedules.new": ["diashows", "diashow-anlegen", "slideshows", "create-a-slideshow"],
  "help.schedules.order": ["diashows", "zufaellig-oder-der-reihe-nach", "slideshows", "shuffled-or-in-order"],
  "help.schedules.fitting": ["diashows", "passend-zum-tag", "slideshows", "pictures-that-fit-the-day"],
  "help.schedules.often": ["diashows", "wie-oft-das-bild-wechselt", "slideshows", "how-often-the-picture-changes"],
  "help.schedules.when": ["diashows", "wann-eine-diashow-laeuft", "slideshows", "when-a-slideshow-runs"],
  "help.schedules.minInterval": ["diashows", "wie-kurz-darf-der-abstand-sein-kuerzestes-intervall", "slideshows", "shortest-interval"],
  "help.schedules.overBudget": ["diashows", "wenn-das-abrufbudget-nicht-reicht", "slideshows", "when-the-request-budget-is-not-enough"],
  "help.schedules.suggestion": ["diashows", "der-vorschlag-fuer-den-anfang", "slideshows", "the-suggestion-to-start-with"],
  "help.schedules.shifts": ["diashows", "was-den-wechsel-verschiebt", "slideshows", "what-moves-a-change"],
  "help.sleep": ["diashows", "ruhezeiten", "slideshows", "sleep-times"],
  "help.sleep.new": ["diashows", "ruhezeit-anlegen", "slideshows", "create-a-sleep-time"],
  "help.sleep.midnight": ["diashows", "ueber-mitternacht-und-sommerzeit", "slideshows", "past-midnight-and-daylight-saving-time"],
  "help.sleep.away": ["diashows", "abwesend", "slideshows", "away"],
  "help.sleep.hold": ["diashows", "ruhemodus-per-schalter", "slideshows", "sleep-mode-by-switch"],
  "help.sleep.savings": ["diashows", "was-eine-ruhezeit-spart-und-was-nicht", "slideshows", "what-a-sleep-time-saves-and-what-it-does-not"],
  "help.budget": ["akku-abrufe", "das-abrufbudget", "battery-and-requests", "the-request-budget"],
  "help.budget.counts": ["akku-abrufe", "was-zaehlt-und-was-nicht", "battery-and-requests", "what-counts-and-what-does-not"],
  "help.budget.share": ["akku-abrufe", "tagesanteil-und-reserve", "battery-and-requests", "daily-share-and-reserve"],
  "help.budget.polling": ["akku-abrufe", "wie-oft-die-rahmen-abgefragt-werden", "battery-and-requests", "how-often-the-frames-are-polled"],
  "help.budget.states": ["akku-abrufe", "knapp-und-aufgebraucht", "battery-and-requests", "tight-and-used-up"],
  "help.budget.example": ["akku-abrufe", "ein-rechenbeispiel", "battery-and-requests", "a-worked-example"],
  "help.battery": ["akku-abrufe", "die-akkuprognose", "battery-and-requests", "the-battery-forecast"],
  "help.battery.vendor": ["akku-abrufe", "herstellerangaben", "battery-and-requests", "vendor-figures"],
  "help.battery.trigger": ["akku-abrufe", "bald-laden-der-ausloeser", "battery-and-requests", "charge-soon-the-trigger"],
  "help.battery.dwell": ["akku-abrufe", "wenig-akku-verlaengert-den-abstand", "battery-and-requests", "low-battery-lengthens-the-interval"],
  "help.automation": ["automationen", "aktionen", "automations", "actions"],
  "help.automation.show": ["automationen", "bild-anzeigen", "automations", "show-an-image"],
  "help.automation.random": ["automationen", "zufaelliges-bild-anzeigen", "automations", "show-a-random-image"],
  "help.automation.temporary": ["automationen", "voruebergehend-anzeigen-und-wiederherstellen", "automations", "show-for-a-while-and-restore"],
  "help.automation.sleep": ["automationen", "ruhen-lassen-und-aufwecken", "automations", "sleep-and-wake"],
  "help.automation.entities": ["automationen", "entitaeten-pro-rahmen", "automations", "entities-per-frame"],
  "help.automation.events": ["automationen", "ereignisse-und-ausloeser", "automations", "events-and-triggers"],
  "help.automation.examples": ["automationen", "beispiele", "automations", "examples"],
  "help.diagnostics": ["automationen", "diagnose-und-protokoll", "automations", "diagnostics-and-log"],
} as const satisfies Record<string, readonly [HelpPage, string, GuidePage, string]>;

export type HelpKey = keyof typeof HELP;

/** The German guide page a topic sits on (the overview page for `help.home`). */
export function helpPage(key: HelpKey): HelpPage {
  return HELP[key][0];
}

/** Where a help topic opens in `lang` (the panel's language by default). */
export function helpUrl(key: HelpKey, lang: Lang = currentLanguage()): string {
  const [page, de, guide, en] = HELP[key];
  if (lang === "de") return `${DE_BASE}${page ? `-${page}` : ""}${de ? `#${de}` : ""}`;
  return guide ? `${EN_BASE}/blob/main/docs/guide/${guide}.md#${en}` : EN_BASE;
}
