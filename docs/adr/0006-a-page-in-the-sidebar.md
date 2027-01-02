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

## Amendment 2027-01-01: the design of the family

The page takes the look that all extensions of the family share:
[the rules](https://github.com/chriguschneider/repo-standard/blob/master/docs/home-assistant-design/README.md)
and `design.css` of repo-standard at commit b13fc61, approved by the owner on
2027-01-01 (#37). Where this ADR said otherwise:

- **`design.css` goes in unchanged**, as the text of `frontend/design.js`; a
  test compares its hash. Lares adds and overrides only in `style.js`. Since
  #53 it is the file at commit 8cbc018 (#63): `page` and `dark` are on the host
  element, `narrow` on an element around `.frame`, and `design.css` makes
  the page as high as the window and keeps head and content in the middle,
  at most 1240 px wide.
- **Head and tabs.** The colour icon, the name and the tabs, each with a
  symbol and a word; on a narrow screen a bar at the bottom. Setup is called
  *Einrichten* in German.
- **Today, from top to bottom:** the status field (*All is well*, or since
  when the data is old, and what runs), *Needs you* for parents (a tablet that
  gives no values), a box per child, the slider. The answer to a button stands
  right below it.
- **Width.** It works from 320 px, not 360 px.
- **Kept on purpose**, where the mockup of the family shows something else:
  only parents change something and nobody else can be given that on the page
  (ADR-0004); screen time and bedtime stay on the box of the child.

## Amendment 2027-01-01: its own symbol in the sidebar

The entry in the sidebar shows the symbol of Lares from repo-standard,
[`docs/icons/sidebar/lares.svg`](https://github.com/chriguschneider/repo-standard/blob/master/docs/icons/sidebar/lares.svg),
the snake that guards the nut, instead of a stock one (#38). Always the same,
one colour, without a state and without a number.

- **An icon set of its own**, `window.customIcons['lares']`, in
  `frontend/lares-icons.js`; `sidebar_icon` is `lares:lares`.
- **The one module that dashboards load.** Where this ADR says *Loaded only
  when somebody opens it*, this module is the exception: the sidebar is drawn
  on every page of the frontend, before any panel module is loaded, so the set
  has to come with `frontend.add_extra_js_url`. It only defines the set and
  imports nothing, so the page itself still loads only when it is opened.
- **Comes and goes with the page.** Added with the panel, from the same
  fingerprint folder, and removed on unload; with *show_page* off, or when
  the address is taken, it is not loaded.
- **When it comes too late**, the entry is drawn empty already and Home
  Assistant does not ask again. Right after defining the set, once, the
  module looks for the `ha-icon` of `#sidebar-panel-lares` through the
  shadow roots of `home-assistant`, `home-assistant-main` and `ha-sidebar`,
  sets a stock symbol, waits for `updateComplete` and sets the name back.
  Every step is optional; no timer, no observer.
- **Not tried yet.** Read in the source of Home Assistant 2026.12; whether the
  symbol is there after a cold start and on a phone is checked on a test
  system. If it stays empty, this amendment is taken back.

## Amendment 2027-01-01: Today and Activity closer to the mockups

As the owner asked in #48, after a look in a real browser at the pictures
`lares-today.png` and `lares-activity.png` of repo-standard:

- **The answer to − and +** stands beside the balance, not below the
  buttons: the balance at the left, the answer beside it, − and + together
  at the right. A good answer goes away by itself after 4 seconds; an error
  stays until the next press. Its place is kept when it is empty, so nothing
  moves. Every other answer still stands right below its button.
  Since #58: in a box too narrow for the answer beside the number, it stands
  on a line of its own below the balance that is always kept free; an error,
  always too long for beside the number, takes a line below it too. Either
  way − and + do not move. Today shows as many boxes in a row as fit at
  about 260 px each.
- **Activity** has two columns on a wide screen: the bookings by day in two
  thirds, the week and the apps in one; on a narrow screen the week comes
  before the bookings, in the order that is read too.

## Amendment 2027-01-01: all four tabs as in the mockups

As the owner asked in #59, after the pictures `lares-today.png`,
`lares-activity.png` and `lares-setup.png` of repo-standard at commit 6ae30dc:

- **Today** has the box *This week* for all children together (received,
  for the tablet, as pocket money, from `lares/week`) below the children,
  beside the slider while both fit, below it on a narrow screen. It is asked
  for only while Today is shown. The status field counts the tablets that are
  on: with one its time left, with several when the first ends. A child with
  a tablet has a bar also when no time runs, empty, so the boxes look alike;
  none while the time left is unknown. The buttons of a box are as wide as
  their words.
- **Activity**: the first chip says *All*; the bookings box has no title of
  its own, each day is a title of the box. The amount shows *+1* and *−1*,
  and screen readers get *+1 Nux*. The week has one row per child with the
  letter, the name, a bar in the colour of the child and the Nuces spent;
  what came in and what it went to is a small line below. The folded line of
  the always allowed apps has an arrow.
- **Rules** has two columns on a wide screen: the worth and the uses at the
  left, the limit and the Nuces per day at the right. Number fields are
  about 140 px wide, never wider than their box. A child is one row with
  letter, name and field; the name of the field is only for screen readers.
- **Setup** has two columns on a wide screen: the box *Areas* with the rows
  *Children*, *Tablets* and *Who may book?*, each a symbol in a circle, a
  title and a small line; for administrators the whole row leads to the
  settings and has an arrow, for others it is a row without one. Beside it
  the box *Family Link* with the last value and that Lares has no other
  connection. Where the mockup shows a switch for the sidebar or a choice of
  who may change something, the page has neither: that is the option
  *show_page* and ADR-0004.
- The table above stays true; *Activity* shows the week and the apps, and
  *Setup* who may book and where the data comes from.

## Amendment 2027-01-01: words that break and buttons that jump

As asked in #62, after measuring in a real browser in both languages:

- **The answer to Lock and Unlock** no longer stands right below the
  buttons of the box: it stands above them, in the free part of the box,
  and takes the place of the note of Lock while it is shown. A good answer
  goes away after 4 seconds, as the one to − and + does; an error stays
  until the next press. **An error after − or +** stands in the same place,
  not on a line below the balance; the good answer to − and + stays beside
  the balance. Where this ADR says *Every other answer still stands right
  below its button*, that is now true of the box to use Nuces and of Rules.
- **Buttons** are as wide as what they say now; no room is kept for the
  words of a busy button. A word on a button never breaks inside; the
  buttons of a box wrap onto a second line instead. Only names may break
  anywhere. *Save* of Rules is as wide as its word, at the left.
- **Activity** has two columns only with about 760 px of page, asked of the
  page (a container query), not of the window: below that, beside an open
  sidebar too, one column with the week first. The week comes before the
  bookings in the page at every width. In the week the bar of a child has a
  line of its own below the name and the Nuces, and the days are a small
  line below the title, with a year only when it is not this one.
- **With both uses off** the box to use Nuces is there while time runs on
  the tablet of the child, with *Stop tablet* only; without running time
  there is none.

## Amendment 2027-01-02: new tabs, setup on the page (ADR-0008)

- **Tabs:** Today, Statistics, Setup. The rules are part of Setup, and
  `/lares/rules` leads there. Activity stays until Statistics is built. Pages
  behind a tab have addresses below it.
- **Today:** a card per child with the slider and the uses inside. The box to
  use Nuces for a chosen child and the box *This week* go; where this ADR says
  *One slider, several uses*, it is now one per card.
- **Setup changes things.** Where this ADR says that the page has no choice of
  who may change something, that is no longer so.
- **The entry in the sidebar** is hidden for users the page is not for. The
  module `lares-icons.js`, which every page of the frontend loads, also sends
  the hidden pages that browser knows, once per load.
- **Humour:** expressions beside plain statements, with a switch.

Each of these holds from the release that brings it. Decided by: owner, ADR-0008.

## Consequences

- A dashboard tile can show a balance and lead to `/lares` with a tap.
- Nobody has to build a dashboard to use Lares.
- Until the page lands, the scaffold's placeholder card is offered in the card
  picker. It does nothing useful, and there is no release with it.

## Amendment 2027-01-02 (ADR-0010)

`/lares/statistics/...` replaces the tab Activity; `/lares/activity` leads there. The bookings with who made them are a page behind the statistics of a child. Decided by: ADR-0008, ADR-0010.
