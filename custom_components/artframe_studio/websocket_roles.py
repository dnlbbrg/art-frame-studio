"""Who may send each websocket command."""

from __future__ import annotations

from .const import DOMAIN

# Who may send each command. Admin commands carry ``require_admin``; a test checks that this
# table covers every command and that each admin one refuses a non-admin before anything else.
ROLES: dict[str, str] = {
    f"{DOMAIN}/{name}": role
    for name, role in (
        ("bootstrap", "user"),
        ("subscribe", "user"),
        ("library/list", "user"),
        ("library/get", "user"),
        ("library/update", "user"),
        ("library/get_edit", "user"),
        ("library/save_edit", "user"),
        ("library/clear_edit", "user"),
        ("library/trash", "admin"),
        ("library/restore", "admin"),
        ("library/purge", "admin"),
        ("library/merge", "admin"),
        ("library/keep_apart", "admin"),
        ("album/create", "admin"),
        ("album/update", "admin"),
        ("album/delete", "admin"),
        ("send", "user"),
        ("delivery/cancel", "user"),
        ("frame/command", "user"),
        ("frame/update", "admin"),
        ("frame/album", "user"),
        ("frame/delete", "admin"),
        ("frame/keep", "admin"),
        ("frame_sync/retry", "admin"),
        ("place/create", "admin"),
        ("place/update", "admin"),
        ("place/delete", "admin"),
        ("place/reorder", "admin"),
        ("place/placements", "admin"),
        ("background/update", "admin"),
        ("background/delete", "admin"),
        ("rotation/upsert", "admin"),
        ("rotation/delete", "admin"),
        ("rotation/enable", "admin"),
        ("rotation/change_now", "admin"),
        ("rotation/preview_usage", "user"),
        ("rotation/preview_rules", "admin"),
        ("rotation/preview_fitting", "admin"),
        ("conditions/candidates", "admin"),
        ("usage/set_share", "admin"),
        ("battery_runtime", "user"),
        ("sleep/plan_upsert", "admin"),
        ("sleep/plan_preview", "admin"),
        ("sleep/plan_delete", "admin"),
        ("sleep/plan_enable", "user"),
        ("sleep/away", "user"),
        ("sleep/wake", "user"),
        ("sleep/nobody_home", "admin"),
        ("sleep/entity_ids", "user"),
        ("import_media", "admin"),
        ("library/tidy", "admin"),
        ("insights/get", "user"),
        ("insights/configure", "admin"),
        ("insights/set_days", "admin"),
    )
}
