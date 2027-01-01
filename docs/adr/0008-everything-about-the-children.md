# ADR-0008: Lares is the place for everything about the children and their devices

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Lares began as accounts of Nuces with tablets beside them (ADR-0002, ADR-0005).
In use, that is half of it: what belongs to a child is spread over calendars,
speakers, rooms and a tablet service, parents and children are chosen in a
dialog of Home Assistant that only administrators can open, and the page shows
every child to anybody who can sign in. The owner accepted a new page on
2027-01-02, drawn in the
[design document](https://chriguschneider.github.io/repo-standard/?page=lares&show=proposal&lang=en).
This ADR decides what it needs. It is built in stages; the tracking issue
*The page for everything about the children* has the order.

## Decision

### What belongs in Lares

Accounts, devices (several per child), rules, protection from Family Link,
calendar, room with its assistant and speaker, music, presence, messages and
the games console: set up in Lares, seen at a glance per child.

- **Every source is optional.** Without it Lares runs on and leaves its part
  out; nothing is shown empty, and a test without the source proves it
  (ADR-0002). Each source sits behind an interface of its own, as tablets do
  (ADR-0005), and gets its own ADR before it is built.
- **Other tools keep** changing events, music accounts, lights, blinds and
  heating. Lares may show some of it and lead there.

### Tabs

**Today, Statistics, Setup.** The rules move into Setup and the tab Rules goes.
*Activity* stays a tab until Statistics replaces it. A page behind a tab has an
address below it (`/lares/setup/…`) and the shared way back; the tab stays
active. `/lares/rules` leads to Setup.

Today has one card per child with everything about that child, spending Nuces
included.

### Who gets what

The server works out one answer per user, `access`, and every command follows it:

| `access` | Who | Gets | Can change |
|---|---|---|---|
| `parent` | a user chosen as a parent | everything | everything, setup included |
| `child` | a user assigned to a child | that child | nothing |
| `setup` | an administrator of Home Assistant who is no child, while there is no parent | the list of users | who the parents are |
| `none` | anybody else, administrators and wall tablets too | that answer, and nothing about the family | nothing |

With `none` the page says it in one sentence, and the other commands answer
`unauthorized`. **The sensors are not affected**: a dashboard can go on showing
balances, and every signed-in user can read them. The view is tidy, not secret
(ADR-0004).

### Setting up on the page

Parents set up Lares on the page, through commands on the server that check the
user before anything else.

- **The first parent.** "There is no parent" means that no chosen parent is an
  active user of Home Assistant. Then, and only then, an administrator may set
  up, and that begins with choosing the parents; whoever is one goes on.
  Afterwards being an administrator makes nobody a parent. The dialog of the
  integration stays as the way back for administrators.
- **Adding Lares no longer requires a parent**: the dialog may leave it empty
  and the page asks. The options dialog still does.
- **The last parent cannot be removed**, counting only active users. A parent
  who switches themselves off is asked first, because they cannot undo it.
- **A user is a parent or a child, never both**, and belongs to one child only.
- **Removing a child deletes its account and bookings**, and asks first.
  Nothing changes on its devices.
- **User IDs.** Choosing people needs them, so the commands of the setup give
  them to somebody with `parent` or `setup` access, and nobody else. The views
  of the other tabs, logs and diagnostics stay without (ADR-0002).
- **A setting works at once.** A reload is for what needs one: adding, removing
  or renaming a child. The answer comes when Lares is loaded again.

**Step by step** is a second view of the same settings. Every step is saved at
once, for the household and not per browser. A child added there **waits** until
the last step: no account, no Nuces, no sensor, not on Today. With *Finish* it
gets the Nuces of that day, and the next ones at midnight (ADR-0003, amended).
An installation that exists counts as set up.

### The entry in the sidebar

Who has `none` does not need the entry. Lares puts `lares` into `hiddenPanels`
of that user, the list *Edit sidebar* writes too, and takes out only its own
entry. **This is no protection and no public interface**: the address still
opens, the lock is `access`. It was tried on Home Assistant 2026.12.4 and is
tried again after a big update.

- While the server has no list for a user, the browser may have its own
  (`sidebarHiddenPanels` in `localStorage`), which a list on the server would
  cover. Then Lares waits until that browser has sent it.
- An empty list covers it too: a key Lares created is removed again.
- Hidden once, not at every start: a user who brings the entry back keeps it.
- Removing the integration takes the entries back. If only its files are
  deleted, they stay in the lists.
- As the page a user starts with, the entry stays visible.

It follows `access`, without a switch per person. So an administrator who is no
parent does not have it either, unlike in the common design, where
administrators always see a page.

### Humour

Short expressions may stand beside a plain statement, never instead of it, and
never in a button, an error, a question before something is deleted or an
entity. The switch *I have no sense of humour* in Setup turns them off for the
household.

### Left out of the accepted design for now

- **Parts whose data come later** (other devices, calendar, room, music,
  kitchen, games console, protection, presence) are not shown until their stage.
- **The switch *Show in the sidebar*.** *show_page* removes the page for
  everybody, and only an administrator can bring it back. It stays in the
  dialog.
- **Notes which user has an account in Family Link.** Nothing Lares reads today
  says so.
- **A daily limit per child.** The limit is one for the household (ADR-0007).
- **Kept although not drawn:** *Needs you*, the switches of the two uses, and
  children without a user of their own.

## Consequences

- This changes parts of ADR-0002, 0003, 0004, 0006 and 0007; each has an
  amendment.
- **A wall tablet loses the page** and its entry after the update; the changelog
  says so, and a dashboard with the sensors takes its place.
- A child no longer sees the rules on a tab.
- Every command has a test for a parent, a child, an administrator with and
  without a parent in place, and anybody else.
- New options and fields of a child that identify somebody stay out of the
  diagnostics.
- The sidebar entry may stop working with any release of Home Assistant. Then
  it is visible to too many, and nothing else breaks.
