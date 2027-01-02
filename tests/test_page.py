"""The page in the sidebar: comes and goes with the entry and its option."""

from __future__ import annotations

import json
import logging
import re
from http import HTTPStatus
from pathlib import Path

import pytest
from homeassistant.components.frontend import (
    DATA_EXTRA_MODULE_URL,
    DATA_PANELS,
    async_register_built_in_panel,
)
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.const import (
    CONF_PARENTS,
    CONF_SHOW_PAGE,
    DOMAIN,
    VERSION,
)
from custom_components.lares.page import (
    FRONTEND_DIR,
    ICONS_FILENAME,
    PAGE_ELEMENT,
    PAGE_FILENAME,
    PAGE_URL_PATH,
    STATIC_URL_BASE,
    fingerprint,
)


def _page(hass: HomeAssistant):
    return hass.data.get(DATA_PANELS, {}).get(PAGE_URL_PATH)


def _module_url(hass: HomeAssistant) -> str:
    return _page(hass).config["_panel_custom"]["module_url"]


async def _setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _set_show_page(
    hass: HomeAssistant, entry: MockConfigEntry, parent: str, show: bool
) -> None:
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [parent], CONF_SHOW_PAGE: show}
    )
    await hass.async_block_till_done()
    assert entry.options[CONF_SHOW_PAGE] is show
    assert entry.state is ConfigEntryState.LOADED


async def test_page_comes_and_goes_with_the_entry(
    hass: HomeAssistant, config_entry: MockConfigEntry, mock_upstream
) -> None:
    await _setup(hass, config_entry)
    page = _page(hass)
    assert page is not None
    assert page.component_name == "custom"
    assert page.sidebar_title == "Lares"
    # Every signed-in user sees it; the server decides what they get.
    assert page.require_admin is False
    custom = page.config["_panel_custom"]
    assert custom["name"] == PAGE_ELEMENT
    assert custom["embed_iframe"] is False

    # A reload removes it and adds it again; registering the static path a
    # second time would fail the setup.
    assert await hass.config_entries.async_reload(config_entry.entry_id)
    await hass.async_block_till_done()
    assert config_entry.state is ConfigEntryState.LOADED
    assert _page(hass) is not None

    assert await hass.config_entries.async_unload(config_entry.entry_id)
    await hass.async_block_till_done()
    assert _page(hass) is None


def _extra_urls(hass: HomeAssistant) -> list[str]:
    return [url for url in hass.data[DATA_EXTRA_MODULE_URL].urls if DOMAIN in url]


async def test_dashboards_load_only_the_icon_set(
    hass: HomeAssistant, hass_client, config_entry: MockConfigEntry, mock_upstream
) -> None:
    await _setup(hass, config_entry)
    base = f"{STATIC_URL_BASE}/{fingerprint(FRONTEND_DIR)}"
    # The page itself is not among them, only the set of its symbol.
    assert _extra_urls(hass) == [f"{base}/{ICONS_FILENAME}"]
    assert _page(hass).sidebar_icon == "lares:lares"
    response = await (await hass_client()).get(f"{base}/{ICONS_FILENAME}")
    assert response.status == HTTPStatus.OK

    assert await hass.config_entries.async_reload(config_entry.entry_id)
    await hass.async_block_till_done()
    assert _extra_urls(hass) == [f"{base}/{ICONS_FILENAME}"]

    assert await hass.config_entries.async_unload(config_entry.entry_id)
    await hass.async_block_till_done()
    assert _extra_urls(hass) == []


async def test_option_off_loads_no_icon_set(
    hass: HomeAssistant, config_entry: MockConfigEntry, users, mock_upstream
) -> None:
    await _setup(hass, config_entry)
    await _set_show_page(hass, config_entry, users.robin.id, False)
    assert _extra_urls(hass) == []

    await _set_show_page(hass, config_entry, users.robin.id, True)
    assert len(_extra_urls(hass)) == 1


async def test_option_hides_and_shows_the_page_without_restart(
    hass: HomeAssistant, config_entry: MockConfigEntry, users, mock_upstream
) -> None:
    await _setup(hass, config_entry)
    assert _page(hass) is not None

    await _set_show_page(hass, config_entry, users.robin.id, False)
    assert _page(hass) is None

    await _set_show_page(hass, config_entry, users.robin.id, True)
    assert _page(hass) is not None


async def test_hidden_page_is_not_added(hass: HomeAssistant, mock_upstream) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        data={},
        options={CONF_PARENTS: ["robin-id"], CONF_SHOW_PAGE: False},
    )
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    assert entry.state is ConfigEntryState.LOADED
    assert _page(hass) is None
    assert _extra_urls(hass) == []


async def test_taken_address_warns_and_the_rest_works(
    hass: HomeAssistant,
    config_entry: MockConfigEntry,
    mock_upstream,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async_register_built_in_panel(hass, "iframe", frontend_url_path=PAGE_URL_PATH)
    with caplog.at_level(logging.WARNING):
        await _setup(hass, config_entry)

    assert config_entry.state is ConfigEntryState.LOADED
    assert "/lares is taken" in caplog.text
    assert _page(hass).component_name == "iframe"
    # Without our entry its symbol has nothing to do.
    assert _extra_urls(hass) == []
    assert hass.states.async_entity_ids("sensor") == []  # no child, no sensor

    # Unloading leaves the other panel alone.
    assert await hass.config_entries.async_unload(config_entry.entry_id)
    await hass.async_block_till_done()
    assert _page(hass).component_name == "iframe"


async def test_files_are_served_from_a_fingerprint_folder(
    hass: HomeAssistant, hass_client, config_entry: MockConfigEntry, mock_upstream
) -> None:
    await _setup(hass, config_entry)
    fp = fingerprint(FRONTEND_DIR)
    base = f"{STATIC_URL_BASE}/{fp}"
    assert _module_url(hass) == f"{base}/{PAGE_FILENAME}"

    client = await hass_client()
    response = await client.get(_module_url(hass))
    assert response.status == HTTPStatus.OK
    assert f"PAGE_VERSION = '{VERSION}'" in await response.text()
    # The modules the page imports come from the same folder.
    for name in ("page-today.js", "style.js", "texts.js"):
        response = await client.get(f"{base}/{name}")
        assert response.status == HTTPStatus.OK, name


def test_fingerprint_follows_the_content(tmp_path: Path) -> None:
    (tmp_path / "a.js").write_text("one", encoding="utf-8")
    (tmp_path / "b.js").write_text("two", encoding="utf-8")
    first = fingerprint(tmp_path)
    assert first == fingerprint(tmp_path)
    assert len(first) == 12

    (tmp_path / "b.js").write_text("three", encoding="utf-8")
    assert fingerprint(tmp_path) != first

    (tmp_path / "b.js").write_text("two", encoding="utf-8")
    assert fingerprint(tmp_path) == first
    (tmp_path / "c.js").write_text("", encoding="utf-8")
    assert fingerprint(tmp_path) != first


def test_release_zip_carries_the_frontend() -> None:
    """HACS installs the zip, so the page must be in it."""
    root = Path(__file__).resolve().parent.parent
    release = (root / ".github" / "workflows" / "release.yml").read_text(
        encoding="utf-8"
    )
    # Zipped recursively from the integration directory, then checked to hold
    # exactly its tracked files: frontend/ cannot go missing.
    assert 'zip -r -X "$GITHUB_WORKSPACE/lares.zip" .' in release
    assert "git ls-files" in release
    # The files come from the folder, so a new module cannot be forgotten.
    names = {p.name for p in FRONTEND_DIR.iterdir() if p.is_file()}
    assert {PAGE_FILENAME, ICONS_FILENAME, "page-today.js", "icon.svg"} <= names
    assert {n for n in names if n.endswith(".js")} >= {
        "setup-rules.js",
        "page-setup.js",
        "design.js",
    }


def test_the_symbols_are_those_of_the_frontend() -> None:
    """symbols.js copies Material Design Icons; they must match the frontend."""
    hass_frontend = pytest.importorskip("hass_frontend")
    icons: dict[str, str] = {}
    for path in (Path(hass_frontend.__file__).parent / "static" / "mdi").glob("*.json"):
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            icons.update(data)
    source = (FRONTEND_DIR / "symbols.js").read_text(encoding="utf-8")
    ours = dict(re.findall(r"^  '?([\w-]+)'?: '([^']+)',$", source, re.MULTILINE))
    assert len(ours) >= 4
    for name, path in ours.items():
        assert icons.get(name) == path, name
