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
  color-scheme: light;
}
/* The slider, scroll bars and fields of the browser follow the theme too. */
.design.dark {
  color-scheme: dark;
}
[hidden] {
  display: none !important;
}
.brand .menu {
  color: inherit;
}
/* Content begins at the left edge of the head, also on a very wide screen:
   no centring, the width ends at max-width of design.js. */
.content {
  margin: 0;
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

/* Today: three children beside each other on a wide screen, the boxes of a
   row equally high and their buttons at the bottom. */
.kids {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s3);
  align-items: stretch;
}
.kids > .use {
  grid-column: 1 / -1;
}
.narrow .kids {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.child {
  display: flex;
  flex-direction: column;
  overflow-wrap: anywhere;
}
.child > .lines {
  margin-bottom: 12px;
}
.child > .actions {
  margin-top: auto;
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
/* The balance at the left, the answer to − and + beside it, the two buttons
   together at the right. The answer has its place even when empty, so
   nothing moves when it comes or goes. */
.amount {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s2);
  margin: var(--s2) 0;
}
.balance {
  display: flex;
  align-items: baseline;
  gap: var(--s1);
  min-width: 0;
}
.amount > .answer {
  margin: 0;
  font-size: 13px;
  line-height: 1.3;
}
.amount > .answer:empty {
  display: block;
}
.steps {
  display: flex;
  gap: var(--s2);
}
.steps .symbol {
  width: 24px;
  height: 24px;
}
.left {
  display: grid;
  gap: var(--s1);
  margin-bottom: var(--s2);
}
.line {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.what {
  display: inline-flex;
  color: var(--secondary-text-color);
}
.button .what {
  color: inherit;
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
/* A track of its own, the same in light and dark: --soft-strong, the part
   left of the thumb in --accent (--fill, set by page-today.js), a thumb of
   24 px on a slider 44 px high to grab. */
.slider input {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  min-width: 0;
  min-height: var(--tap);
  margin: 0;
  background: none;
  cursor: pointer;
}
.slider input::-webkit-slider-runnable-track {
  height: 8px;
  border-radius: 4px;
  background: linear-gradient(to right, var(--accent) var(--fill, 0%), var(--soft-strong) var(--fill, 0%));
}
.slider input::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 24px;
  height: 24px;
  margin-top: -8px;
  border: 0;
  border-radius: 50%;
  background: var(--accent);
}
.slider input::-moz-range-track {
  height: 8px;
  border-radius: 4px;
  background: var(--soft-strong);
}
.slider input::-moz-range-progress {
  height: 8px;
  border-radius: 4px;
  background: var(--accent);
}
.slider input::-moz-range-thumb {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 50%;
  background: var(--accent);
}
/* On a wide screen the box to use Nuces is no wider than it needs, and its
   buttons are as wide as their words. */
.design:not(.narrow) .view > .use {
  max-width: 560px;
}
.use .actions .button {
  flex: 0 1 auto;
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
.button.round-only[data-busy='true'] .symbol {
  display: none;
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

/* Activity: the chips over the full width, the bookings in two thirds and
   the week with the apps in one third; one below the other on a narrow
   screen, where the week comes first (page-activity.js). */
.activity {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  align-items: start;
}
.activity > :not(.bookings):not(.side) {
  grid-column: 1 / -1;
}
.narrow .activity {
  grid-template-columns: minmax(0, 1fr);
}
.side {
  display: grid;
  gap: var(--s3);
  min-width: 0;
}
.narrow .side {
  gap: 12px;
}
.box > h2 {
  margin-bottom: var(--s2);
}
.row .value {
  flex: none;
  max-width: 50%;
}
.day + .day {
  margin-top: var(--s3);
}
.day-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--secondary-text-color);
}
.day-title + .row {
  border-top: 0;
}
.booking time {
  display: block;
}
.groups {
  display: grid;
  gap: var(--s4);
}
.group {
  display: grid;
  gap: var(--s1);
  min-width: 0;
}
.group > .top {
  margin-bottom: 0;
}
.group h3 {
  font-size: 15px;
}
.measure {
  display: grid;
  gap: 2px;
}
.measure .line {
  justify-content: space-between;
}
.measure .text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.group > .more {
  justify-self: start;
}
.allowed summary {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  cursor: pointer;
  font-weight: 600;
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
