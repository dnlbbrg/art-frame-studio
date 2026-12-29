"""Links offered to the texts as placeholders.

hassfest forbids raw URLs in strings.json, so every link there is a ``{help_<anchor>}``
placeholder whose value is set here. The guide exists in English and German;
``help_placeholders`` picks the table of the Home Assistant system language (a flow cannot know
the language of the person looking at it). Every entry point (config flow, options flow,
repairs) passes the result.
"""

from __future__ import annotations

from typing import Final

MANUAL_URL: Final = "https://github.com/dnlbbrg/art-frame-studio/blob/main/MANUAL.md"
TOKEN_HELP_URL: Final = "https://support.switch-bot.com/hc/articles/12822710195351"

_HELP_EN: Final[dict[str, str]] = {
    "help_a_schedule_never_changes": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#a-slideshow-never-changes",
    "help_app_sign_in_expired": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#app-sign-in-expired",
    "help_change_or_disconnect_the_app_account": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#change-or-disconnect-the-app-account",
    "help_daily_limit_reached_during_setup": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#daily-limit-reached-during-setup",
    "help_daily_share_and_reserve": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/battery-and-requests.md#daily-share-and-reserve",
    "help_daily_share_of_requests": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#daily-share-of-requests",
    "help_deprecated_quiet_hours_fields": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#deprecated-quiet-hours-fields",
    "help_diagnostics_and_log": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/automations.md#diagnostics-and-log",
    "help_frame_is_offline": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#frame-is-offline",
    "help_frame_full_or_error_402_and_7301": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#frame-full-or-error-402-and-7301",
    "help_how_often_the_frames_are_polled": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/battery-and-requests.md#how-often-the-frames-are-polled",
    "help_no_frame_found": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#no-frame-found",
    "help_no_space_on_the_server": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#no-space-on-the-server",
    "help_notices_under_repairs": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#notices-under-repairs",
    "help_quiet_hours_now_apply_to_several_schedules": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#quiet-hours-now-apply-to-several-slideshows",
    "help_remove_art_frame_studio": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#remove-art-frame-studio",
    "help_renew_token_and_secret": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#renew-token-and-secret",
    "help_request_budget_used_up": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#request-budget-used-up",
    "help_sign_in_to_the_app_account_again": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#sign-in-to-the-app-account-again",
    "help_something_unexpected_happened": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#something-unexpected-happened",
    "help_step_2_get_token_and_secret_from_the_switchbot_app": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#step-2-get-token-and-secret-from-the-switchbot-app",
    "help_step_3_frames_found": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#step-3-frames-found",
    "help_step_4_what_the_app_account_unlocks": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#step-4-what-the-app-account-unlocks",
    "help_switchbot_cloud_not_reachable": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#switchbot-cloud-not-reachable",
    "help_the_app_account_cannot_be_connected": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#the-app-account-cannot-be-connected",
    "help_the_home_assistant_clock_is_wrong": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#the-home-assistant-clock-is-wrong",
    "help_the_library_is_still_there_after_removal": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#the-library-is-still-there-after-removal",
    "help_the_library_makes_backups_large": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#the-library-makes-backups-large",
    "help_token_or_secret_is_not_accepted": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md#token-or-secret-is-not-accepted",
    "help_two_factor_sign_in": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#two-factor-sign-in",
    "help_without_an_app_account": "https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#without-an-app-account",
}

_HELP_DE: Final[dict[str, str]] = {
    "help_a_schedule_never_changes": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#diashow-wechselt-nie",
    "help_app_sign_in_expired": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#app-anmeldung-abgelaufen",
    "help_change_or_disconnect_the_app_account": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#app-konto-wechseln-oder-trennen",
    "help_daily_limit_reached_during_setup": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#tageslimit-beim-einrichten-erreicht",
    "help_daily_share_and_reserve": "https://alles-automatisch.de/lernen/art-frame-studio-akku-abrufe#tagesanteil-und-reserve",
    "help_daily_share_of_requests": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#tagesanteil-an-abrufen",
    "help_deprecated_quiet_hours_fields": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#veraltete-felder-fuer-ruhezeiten",
    "help_diagnostics_and_log": "https://alles-automatisch.de/lernen/art-frame-studio-automationen#diagnose-und-protokoll",
    "help_frame_is_offline": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#rahmen-ist-offline",
    "help_frame_full_or_error_402_and_7301": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#rahmen-voll-oder-fehler-402-und-7301",
    "help_how_often_the_frames_are_polled": "https://alles-automatisch.de/lernen/art-frame-studio-akku-abrufe#wie-oft-die-rahmen-abgefragt-werden",
    "help_no_frame_found": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#kein-rahmen-gefunden",
    "help_no_space_on_the_server": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#kein-platz-auf-dem-server",
    "help_notices_under_repairs": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#meldungen-unter-reparaturen",
    "help_quiet_hours_now_apply_to_several_schedules": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#ruhezeiten-gelten-fuer-mehrere-diashows",
    "help_remove_art_frame_studio": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#art-frame-studio-entfernen",
    "help_renew_token_and_secret": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#token-und-secret-erneuern",
    "help_request_budget_used_up": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#abrufbudget-aufgebraucht",
    "help_sign_in_to_the_app_account_again": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#neu-anmelden-beim-app-konto",
    "help_something_unexpected_happened": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#etwas-unerwartetes-ist-passiert",
    "help_step_2_get_token_and_secret_from_the_switchbot_app": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#schritt-2-token-und-secret-aus-der-switchbot-app-holen",
    "help_step_3_frames_found": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#gefundene-rahmen",
    "help_step_4_what_the_app_account_unlocks": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#was-das-app-konto-freischaltet",
    "help_switchbot_cloud_not_reachable": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#switchbot-cloud-nicht-erreichbar",
    "help_the_app_account_cannot_be_connected": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#app-konto-laesst-sich-nicht-verbinden",
    "help_the_home_assistant_clock_is_wrong": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#die-uhr-von-home-assistant-geht-falsch",
    "help_the_library_is_still_there_after_removal": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#bibliothek-nach-dem-entfernen-noch-da",
    "help_the_library_makes_backups_large": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#bibliothek-macht-backups-gross",
    "help_token_or_secret_is_not_accepted": "https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung#token-oder-secret-wird-nicht-angenommen",
    "help_two_factor_sign_in": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#zwei-faktor-anmeldung",
    "help_without_an_app_account": "https://alles-automatisch.de/lernen/art-frame-studio-einrichten#ohne-app-konto",
}


def help_placeholders(language: str) -> dict[str, str]:
    """Return every ``help_*`` placeholder value for the guide in ``language``."""
    return dict(_HELP_DE if language.startswith("de") else _HELP_EN)
