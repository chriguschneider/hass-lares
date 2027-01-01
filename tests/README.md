# Tests

## How to run

```
pip install -r requirements_test.txt
ruff check custom_components tests
pytest -q
```

Integration tests use `pytest-homeassistant-custom-component` (`hass`
fixture). Every test that sets up an entry requests `mock_upstream`
(`tests/conftest.py`), so the suite never touches the network.

## No fixtures of data

Lares has no upstream of its own, so there is nothing to replay. Screen time and
app lists of a real account must not be used here, not even trimmed (ADR-0002).
Tests invent a family: the children Alex, Sam and Mia, the parents Robin and Kim.
Tablets are played by a fake adapter (ADR-0005): `tests/fake_tablets.py`,
installed by the `tablets` fixture. `tests/test_family_link.py` puts devices
and entities into the registries by hand, never a real account.

## The symbol of the sidebar

`tests/fixtures/lares-sidebar.svg` is the drawing from repo-standard,
[`docs/icons/sidebar/lares.svg`](https://github.com/chriguschneider/repo-standard/blob/master/docs/icons/sidebar/lares.svg),
as quoted in #38, unchanged. `tests/icons.test.js` compares the path of
`lares-icons.js` with it.
