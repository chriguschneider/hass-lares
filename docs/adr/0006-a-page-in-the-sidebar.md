# ADR-0006: The interface is a page in the sidebar

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Managing Nuces, tablets and rules needs more room than a card, and belongs
together. The sibling [Bright Side](https://github.com/chriguschneider/hass-bright-side)
has a page of its own in the sidebar, made with `panel_custom` and plain ES
modules inside the integration, without a build step.

## Decision

**A page at `/lares`**, element `lares-page`, file `frontend/lares-page.js`,
registered with `panel_custom.async_register_panel`. Every tab has an address of
its own, so that the back button, a reload and a bookmark work:

| Tab | Address | Shows |
|---|---|---|
| Today | `/lares/today` | what needs attention, every child with balance, time left, screen time and bedtime, and the controls |
| Activity | `/lares/activity` | the day of every child as a band (sleep, school, tablet), the bookings with who made them, the week in numbers |
| Rules | `/lares/rules` | the value of a Nux, Nuces per day, the most tablet time per day, the uses |
| Setup | `/lares/setup` | who may do what, and where the data comes from |

**One slider, several uses.** A parent picks a child and a number of Nuces, then
taps what they are for: tablet, or pocket money. Each button says what the
number is worth there. A later use is one more button, not another slider.

**Shown by default**, unlike in Bright Side: there the page is an extra, here it
is the interface. An option hides it. When the address is taken, a warning is
logged and the rest works.

**The server decides what a user gets** (ADR-0004). The page asks the websocket
commands `lares/...`, which are internal and may change with any version.

**Loaded only when somebody opens it.** Dashboards do not load the page. The
files are served from a folder whose name is a fingerprint of their content, so
that all modules change together after an update.

**Text goes in with `textContent`, never `innerHTML`.** Names of children and
apps are not trusted markup. The page has English and German texts and follows
the language of the user, and it works on a phone 360 px wide, in light and dark
themes, and with the keyboard. A child has a colour, but never a colour alone.

**The repo is rendered with the variant `with-card`.** It is the variant that
brings what this page needs: JavaScript inside the integration, vitest and
CodeQL for it, and its version checked against the manifest. The placeholder
card that comes with it, `lares-card.js`, is replaced by the page when the page
lands. For dashboards there are sensors; a card of its own needs a reason and an
ADR.

## Consequences

- A dashboard tile can show a balance and lead to `/lares` with a tap.
- Nobody has to build a dashboard to use Lares.
- Until the page lands, the scaffold's placeholder card is offered in the card
  picker. It does nothing useful, and there is no release with it.
