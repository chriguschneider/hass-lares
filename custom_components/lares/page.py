"""The page in the sidebar (ADR-0006).

Registered with ``panel_custom`` on every setup and removed on every unload,
so the page comes and goes with the entry and its option without a restart.
Dashboards do not load it: nothing is added with ``add_extra_js_url``.
"""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

PAGE_URL_PATH = DOMAIN
PAGE_ELEMENT = "lares-page"
PAGE_FILENAME = "lares-page.js"
PAGE_TITLE = "Lares"
PAGE_ICON = "mdi:account-child-circle"
FRONTEND_DIR = Path(__file__).parent / "frontend"
# Not below /lares: the frontend answers every path whose first segment is a
# panel with its index page, which would shadow the files.
STATIC_URL_BASE = f"/{DOMAIN}_static"
_STATIC_PATHS = f"{DOMAIN}_page_static_paths"


def fingerprint(directory: Path) -> str:
    """A short hash over the names and content of every file below directory.

    The files are served from a folder of this name, so after an update all
    modules change together and no browser mixes a cached old one in.
    """
    digest = hashlib.sha256()
    for path in sorted(p for p in directory.rglob("*") if p.is_file()):
        digest.update(path.relative_to(directory).as_posix().encode())
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:12]


async def async_register_page(hass: HomeAssistant) -> bool:
    """Serve frontend/ and add the page; False when the address is taken."""
    fp = await hass.async_add_executor_job(fingerprint, FRONTEND_DIR)
    base = f"{STATIC_URL_BASE}/{fp}"
    # HA cannot unregister a static path and registering one twice raises:
    # each folder is added once per HA run.
    registered: set[str] = hass.data.setdefault(_STATIC_PATHS, set())
    if base not in registered:
        await hass.http.async_register_static_paths(
            # The name changes with the content, so caching is safe.
            [StaticPathConfig(base, str(FRONTEND_DIR), cache_headers=True)]
        )
        registered.add(base)

    try:
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PAGE_URL_PATH,
            webcomponent_name=PAGE_ELEMENT,
            sidebar_title=PAGE_TITLE,
            sidebar_icon=PAGE_ICON,
            module_url=f"{base}/{PAGE_FILENAME}",
            embed_iframe=False,
            require_admin=False,
        )
    except ValueError:
        _LOGGER.warning(
            "The address /%s is taken by another panel; Lares works without its page",
            PAGE_URL_PATH,
        )
        return False
    return True


@callback
def async_unregister_page(hass: HomeAssistant) -> None:
    """Remove the page. Only called when it was ours."""
    frontend.async_remove_panel(hass, PAGE_URL_PATH, warn_if_unknown=False)
