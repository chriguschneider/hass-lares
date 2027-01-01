// What Lares needs on top of the family design (design.js), or does
// differently. Colours come only from the theme variables of Home Assistant
// and from design.js, so light and dark themes both work; nothing is wider
// than the screen, so a phone 320 px wide does not scroll sideways.

import { SYMBOLS } from './symbols.js';

// A symbol of symbols.js as a mask, drawn in the colour of the text.
const mask = (name) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${SYMBOLS[name]}"/></svg>`,
  )}")`;

// The room design.js gives the turning mark of a busy button: 16 px and the
// gap of 7 px of .button.
const TURNING = 'calc(16px + 7px)';

export const STYLE = `
/* Height, centring and dark come from design.js, with page and dark on the
   host. Nothing may push the page sideways on a phone. */
.frame {
  overflow-x: hidden;
}
.brand .menu {
  color: inherit;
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

/* Today: as many children beside each other as fit at about 260 px each, the
   boxes of a row equally high and their buttons at the bottom. */
.kids {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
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
  container: child / inline-size;
}
.child > .lines {
  margin-bottom: 12px;
}
/* The buttons of a box stay on one line. The note of Lock takes its room
   from the free part of the box, right above them, so they stay level with
   those of the boxes beside it. */
.child > .actions {
  margin-top: auto;
  flex-wrap: nowrap;
}
.child > .lock-note {
  margin-top: auto;
}
.child > .lock-note:not(:empty) + .actions {
  margin-top: var(--s2);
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
   nothing moves when it comes or goes. A number and its word never break. */
.amount {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: "balance answer steps";
  align-items: center;
  gap: var(--s2);
  margin: var(--s2) 0;
}
.balance {
  grid-area: balance;
  display: flex;
  align-items: baseline;
  gap: var(--s1);
  white-space: nowrap;
  overflow-wrap: normal;
}
.amount > .answer {
  grid-area: answer;
  margin: 0;
  min-height: 1.3em;
  font-size: 13px;
  line-height: 1.3;
  overflow-wrap: break-word;
}
/* An error is longer than the room beside the number: a line of its own,
   so − and + stay where they are. */
.amount > .answer.problem {
  grid-area: 2 / 1 / 3 / -1;
}
.steps {
  grid-area: steps;
  display: flex;
  gap: var(--s2);
}
/* A box too narrow for the answer beside the number (the number, about
   65 px of answer, − and +) keeps a line below them free for it. */
@container child (max-width: 259px) {
  .amount {
    grid-template-areas: "balance . steps" "answer answer answer";
  }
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
/* Below the children the box to use Nuces and This week, beside each other
   while both fit and one below the other when not; on a narrow screen
   always below each other. */
.bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--s3);
  min-width: 0;
}
.bottom > .use {
  flex: 2 1 300px;
}
.bottom > .week {
  flex: 1 1 240px;
}
.narrow .bottom {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
/* On a wide screen the box to use Nuces is no wider than it needs, and the
   buttons of every box are as wide as their words. */
:not(.narrow) > .frame .bottom > .use {
  max-width: 560px;
}
.use .actions .button,
.child > .actions .button {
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
/* The answer to a button (design.js) stays clear of the edge when it is
   scrolled into view. */
.answer {
  scroll-margin-bottom: var(--s3);
}
/* Never by colour alone: a cross beside an error, a check mark beside a
   good answer. */
.answer.problem:not(:empty)::before,
.answer.done:not(:empty)::before {
  content: "";
  flex: none;
  align-self: flex-start;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  background: currentColor;
  -webkit-mask: ${mask('close')} center / contain no-repeat;
  mask: ${mask('close')} center / contain no-repeat;
}
.answer.done:not(:empty)::before {
  -webkit-mask-image: ${mask('check')};
  mask-image: ${mask('check')};
}

/* A busy button says what is going on, in place of its words. Both take
   room all the time, the busy ones with the room of the turning mark, so
   the button keeps its width. */
.words {
  display: inline-grid;
}
.words > span {
  grid-area: 1 / 1;
}
.words > .working {
  padding-inline-start: ${TURNING};
}
.words > [aria-hidden="true"] {
  visibility: hidden;
}
.words.running {
  margin-inline-start: calc(-1 * ${TURNING});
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
/* The days are the titles of the box, each one like the title of a box. */
.day + .day {
  margin-top: var(--s4);
}
.day-title {
  margin-bottom: var(--s2);
}
.day-title + .row {
  border-top: 0;
}
/* Read by screen readers, not seen: "+1 Nux" for the "+1" shown. */
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
/* This week: per child the letter, the name, a bar in its colour and the
   Nuces spent; the small line below from the name on. */
.week-list {
  display: grid;
  gap: 12px;
}
.week-child {
  display: grid;
  grid-template-columns: auto minmax(0, max-content) minmax(40px, 1fr) auto;
  align-items: center;
  gap: var(--s1) var(--s2);
  min-width: 0;
}
.week-child > .name {
  overflow-wrap: anywhere;
}
.week-child > .value {
  font-weight: 600;
  white-space: nowrap;
}
.week-child > .small {
  grid-column: 2 / -1;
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
/* The folded line shows an arrow that it opens, turned down when open. */
.allowed summary {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s2);
  cursor: pointer;
  font-weight: 600;
  list-style: none;
}
.allowed summary::-webkit-details-marker {
  display: none;
}
.allowed summary .symbol {
  color: var(--secondary-text-color);
}
.allowed[open] summary .symbol {
  transform: rotate(90deg);
}
.problem-box strong {
  display: block;
}

/* Setup: the areas at the left, Family Link at the right; one below the
   other on a narrow screen. The second line of an area sits under its
   name, and a row that leads on is a button over its whole width. */
.setup .columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s3);
  align-items: start;
}
.narrow .setup .columns {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.setup .row .text {
  display: grid;
  gap: 2px;
}
.setup .row.link {
  text-align: start;
}
.setup .row .round {
  color: var(--accent-text);
}
.family-link {
  display: grid;
  gap: var(--s2);
}
.family-link > h2 {
  margin-bottom: 0;
}
.family-link .problem-line {
  color: var(--error-color);
  font-weight: 600;
}

/* Rules: two columns on a wide screen, one on a narrow one; fields below
   each other, the Save button and its answer below all. */
.rules .columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s3);
  align-items: start;
}
.rules .column {
  display: grid;
  gap: var(--s3);
  min-width: 0;
}
.narrow .rules .columns,
.narrow .rules .column {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.rules .field + .field {
  margin-top: 12px;
}
/* A number field is as wide as a number needs, never wider than its box. */
.rules .field input {
  width: 140px;
  max-width: 100%;
}
/* Per child one row: letter, name, field; the line of 30 days below. */
.child-row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}
.child-row > h3 {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.child-row > .field {
  flex: 0 1 140px;
  min-width: 0;
}
.child-row > .shown .value {
  font-weight: 600;
}
.rules > .actions,
.rules > .answer {
  margin-top: 0;
}
/* In the grid of the view an empty answer would still add a gap. */
.rules > .answer:empty {
  display: none;
}
`;
