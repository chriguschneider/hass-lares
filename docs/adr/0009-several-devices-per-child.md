# ADR-0009: A child can have several devices, and a photo

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

A child has exactly one tablet (`CONF_TABLET`). Family Link often knows more than one device for a child, and gives time, stops and locks per device. ADR-0008 puts several devices per child into Lares. The page should also show a child by the picture it already has in Home Assistant.

## Decision

**Storage.** The subentry of a child keeps `tablets`, a list of device IDs in the order chosen. A subentry that only has the old `tablet` is read as a list of one; every later write stores `tablets` and drops `tablet`. Nothing else of a child changes: account, bookings, rules and sensor stay. A device belongs to one child at most.

**The main device** is the first of the list. An action or command that names no device means the main device, so every call that works today does the same tomorrow.

**One device per call.** `release`, `stop_tablet`, `lock_tablet`, `unlock_tablet` and their websocket commands take an optional `tablet`. A device that is not one of the child's is refused (`wrong_tablet`). There is no "all devices" call, so nothing can half succeed. The selector in `services.yaml` names the integration `familylink`, so that the dialog offers only its devices. This is an exception to ADR-0005; no Python outside the adapter uses the name.

**Booking and limit stay per child.** A release gives time to one device and books one `tablet` booking as before; the booking does not name the device. The limit of the day (`tablet_limit`) is the sum of the tablet bookings of the child on the local day, over all devices. There is still one release per child at a time, which keeps balance and limit from being used twice by two devices. Turns (ADR-0005, #71) stay one lock per device.

**Who gets device IDs.** The family view gives a parent the ID of each device, because a command has to name it. A child gets names and values only. Device IDs appear in no log and no diagnostics.

**Photo.** The view carries `picture` for a child: the `entity_picture` of the person entity whose `user_id` is the user of the child, if it has one. It is read when the view is built, never stored; a change of that attribute sends a new view. Only a path of Home Assistant or an `http(s)` address is passed on. Without a user, a person or a picture the page shows the first letter. It follows `access`: `none` and `setup` get nothing, a child only its own. Pictures uploaded in Home Assistant are served without sign-in at an address that cannot be guessed; Lares adds nothing to that.

## Consequences

- A release on one device does not move to another; locking one device leaves the others open. The page says the state of each.
- An older version of Lares does not read `tablets`: after going back, devices have to be chosen again. Accounts are not affected.
- The old key `tablet` of the views and of `setup/child/save` goes once the page no longer uses it.

## Amendment 2027-01-02 (#167)

The old key `tablet` went with #136: the views carry `tablets` only, and `setup/child/save` stores `tablets` and drops a `tablet` it finds. The apps of the account that went with it (the adapter's `apps()`) are gone too; the apps of a day come from the kept app times (ADR-0010). An open page now follows the entities of the devices its user sees and gets a new view at most once in 2 s after one of them changed, besides the one of every minute; a child still gets only its own. Decided by: owner (#167).
