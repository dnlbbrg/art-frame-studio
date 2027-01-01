"""The keep_on_frame action: keep a picture on a frame, or allow its deletion again."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.helpers.service import async_register_admin_service
import probatio

from .const import DOMAIN
from .frame_keep import async_set_kept
from .runtime import async_notify_changed
from .service_schemas import TARGET
from .services_frames import each_frame

if TYPE_CHECKING:
    from .runtime import ArtFrameRuntime

KEEP_SCHEMA = probatio.Schema(
    {
        **TARGET,
        probatio.Required("image_id"): str,
        probatio.Optional("keep", default=True): bool,
    }
)

type Addressed = Callable[[ServiceCall], Awaitable[tuple[ArtFrameRuntime, list[str]]]]


def async_setup_keep_service(hass: HomeAssistant, addressed: Addressed) -> None:
    """Register keep_on_frame, admin only like deleting; ``addressed`` finds the frames."""

    async def keep_on_frame(call: ServiceCall) -> dict[str, Any]:
        runtime, device_ids = await addressed(call)

        async def keep(device_id: str) -> dict[str, Any]:
            result = await async_set_kept(
                runtime, device_id, image_id=call.data["image_id"], keep=call.data["keep"]
            )
            async_notify_changed(hass, "frames", {"device_id": device_id})
            return {"device_id": device_id, **result}

        return {"frames": await each_frame(runtime, device_ids, keep)}

    async_register_admin_service(
        hass,
        DOMAIN,
        "keep_on_frame",
        keep_on_frame,
        schema=KEEP_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )
