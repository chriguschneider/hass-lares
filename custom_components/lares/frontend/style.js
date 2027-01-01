// What Lares needs on top of the family design (design.js), or does
// differently. Colours come only from the theme variables of Home Assistant
// and from design.js, so light and dark themes both work; nothing is wider
// than the screen, so a phone 320 px wide does not scroll sideways.

export const STYLE = `
/* The page is as high as the window, and only the content scrolls: head and
   tabs stay, and the bar at the bottom of a narrow screen stays at the
   bottom. ha-panel-custom has no height, so 100% would be the height of the
   content (docs/upstream.md); dvh follows the bar of a phone's browser, vh
   is for browsers without it. */
:host {
  display: block;
  height: 100vh;
  height: 100dvh;
}
.design {
  height: 100%;
  overflow-x: hidden;
}
[hidden] {
  display: none !important;
}
.brand .menu {
  color: inherit;
}
.content {
  margin: 0 auto;
}
.content:focus-visible {
  outline-offset: -2px;
}
.tabs .count {
  margin-left: 2px;
}
/* Words stay whole in both languages: the tabs share the width instead of
   breaking inside a word. */
.tabs button {
  min-width: 0;
  overflow-wrap: normal;
  word-break: normal;
  hyphens: manual;
}
.narrow .tabs button span:not(.count) {
  max-width: 100%;
  overflow: hidden;
  text-overflow: clip;
}
.view {
  grid-column: 1 / -1;
  display: grid;
  gap: var(--s3);
  min-width: 0;
}
.narrow .view {
  gap: 12px;
}
.view > .empty img {
  display: block;
}

/* Today: three children beside each other on a wide screen. */
.kids {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s3);
  align-items: start;
}
.kids > .use {
  grid-column: 1 / -1;
}
.narrow .kids {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.child {
  overflow-wrap: anywhere;
}
/* The chosen child: a stronger line, and aria-pressed on its Use button. */
.child[data-chosen='true'] {
  border: 2px solid var(--accent);
  padding: 15px;
}
.who {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}
.locked {
  display: inline-flex;
  align-items: center;
  gap: var(--s1);
}
.locked .symbol {
  width: 16px;
  height: 16px;
}
.amount {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  margin: var(--s2) 0;
}
.balance {
  display: flex;
  align-items: baseline;
  gap: var(--s1);
  min-width: 0;
}
.left {
  display: grid;
  gap: var(--s1);
  margin-bottom: var(--s2);
}
.line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 var(--s2);
}
.lines {
  display: grid;
  gap: 2px;
}
.slider {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--s1) 12px;
  align-items: center;
  margin-top: var(--s2);
}
.slider label {
  grid-column: 1 / -1;
  font-weight: 600;
}
.slider input {
  width: 100%;
  min-width: 0;
  min-height: var(--tap);
  accent-color: var(--accent);
}
.confirm {
  display: grid;
  gap: var(--s2);
  margin-top: 12px;
}
.confirm p {
  font-weight: 600;
}
.actions .button {
  flex: 1 1 auto;
  min-width: 0;
  white-space: normal;
}
/* The pressed button turns while its command runs (design.js, .busy). */
.button[data-busy='true']::before {
  content: '';
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: turn 1s linear infinite;
}
/* A round button has room for the turning mark only. */
.button.round-only[data-busy='true'] {
  font-size: 0;
}
/* The answer to a button, right below it. */
.answer {
  margin-top: var(--s2);
  scroll-margin-bottom: var(--s3);
}
.answer:empty {
  display: none;
}
.answer[data-tone='error'] {
  color: var(--error-color);
  font-weight: 600;
}

/* Loading: quiet grey shapes of what is coming. */
.placeholder {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s3);
}
.placeholder .status,
.placeholder .bookings {
  grid-column: 1 / -1;
  min-height: 70px;
}
.placeholder .child,
.placeholder .week {
  min-height: 180px;
}
.narrow .placeholder {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

/* Activity. */
.box > h2 {
  margin-bottom: var(--s2);
}
.row .value {
  flex: none;
  max-width: 50%;
}
.row .amounts {
  display: grid;
  justify-items: end;
  gap: 2px;
  text-align: right;
}
.amounts span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--person);
}
.groups {
  display: grid;
  gap: var(--s4);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
}
.group h3 {
  font-size: 15px;
  margin-top: var(--s2);
}
.problem-box strong {
  display: block;
}

/* Setup: the second line of an area sits under its name. */
.setup .row .text {
  display: grid;
  gap: 2px;
}
.setup .row.problem strong {
  color: var(--error-color);
}

/* Rules: fields below each other, the Save button and its answer below all. */
.rules .field + .field,
.rules .group .field {
  margin-top: 12px;
}
.rules .field .error[hidden],
.rules .field .small[hidden] {
  display: none;
}
.rules > .actions,
.rules > .answer {
  margin-top: 0;
}
`;
