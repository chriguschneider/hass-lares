# ADR-0004: Only parents change something, and the server checks it

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

In Home Assistant every signed-in user can change a helper, press a button
entity or call an action, and the app's search finds them all. A child with the
app on the tablet is a signed-in user. Hiding a button on a page protects
nothing.

## Decision

**Parents are a list of Home Assistant users**, chosen in the options. Only
administrators of Home Assistant can open those options. Being an administrator
alone does not make anybody a parent.

**Every command that changes something checks the user on the server**, before
anything else happens: `connection.user` in websocket commands, `context.user_id`
in actions. Somebody else gets `unauthorized`. A call without a user (an
automation, a script started by one) is refused as well; whether automations
may book is a decision for a later ADR.

**No entity can change anything.** There are sensors, and no `number`, `button`,
`switch` or `select`: those would be open to everybody.

**Who sees what on the page** is decided on the server too:

| User | Sees | Can change |
|---|---|---|
| a parent | everything | everything |
| a user assigned to a child | that child | nothing |
| anybody else, e.g. a wall tablet | all children | nothing |

Buttons are not drawn for somebody who may not press them. That is for clarity,
the check on the server is the protection.

## Consequences

- Every command that changes something has a test with a parent, a child, an
  administrator who is not a parent, and no user at all.
- **The view of a child is tidy, not secret.** Sensor states can be read by
  every signed-in user of Home Assistant, including those of the siblings. The
  README must say so.
- Without a parent in the options nobody can book. Setup therefore asks for at
  least one.
