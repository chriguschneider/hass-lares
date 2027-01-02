// What Lares needs on top of the family design (design.js), or does
// differently. Colours come only from the theme variables of Home Assistant
// and from design.js, so light and dark themes both work; nothing is wider
// than the screen, so a phone 320 px wide does not scroll sideways.

import { SYMBOLS } from './symbols.js';
import { NUT_THUMB } from './nut.js';

// A symbol of symbols.js as a mask, drawn in the colour of the text.
const mask = (name) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${SYMBOLS[name]}"/></svg>`,
  )}")`;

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

/* Needs you: on a phone the text keeps a readable width and the button
   drops below it instead of squeezing it. */
.needs .row {
  flex-wrap: wrap;
}
.needs .row > .text {
  flex: 1 1 150px;
}
.needs .row > .button {
  margin-left: auto;
}
/* The second line of the status field is as big and dark as the first. */
.status .small {
  font-size: inherit;
  color: inherit;
}

/* Parents: the box with the users and Good to know side by side on a wide
   screen, one below the other on a narrow one. */
.parents {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
}
.parents > * {
  grid-column: 1 / -1;
}
.parents > .box {
  grid-column: auto;
}
.narrow .parents {
  grid-template-columns: minmax(0, 1fr);
}
.narrow .parents > .box {
  grid-column: 1 / -1;
}

/* Today: as many children beside each other as fit at about 260 px each, the
   boxes of a row equally high and their buttons at the bottom. */
.kids {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: var(--s3);
  align-items: stretch;
}
.narrow .kids {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.child {
  display: flex;
  flex-direction: column;
  container: child / inline-size;
}
/* An error after − and + takes its room from the free part of the box,
   right above the line of facts, so that stays level with those of the boxes
   beside it. */
.child > .said {
  margin-top: auto;
}
.said > .answer:not(:empty) {
  margin: 0 0 var(--s2);
}
/* One line at the bottom: bedtime and screen time, a symbol and a value. */
.facts {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--s2);
  padding-top: 12px;
  margin-top: var(--s2);
  border-top: 1px solid var(--divider-color);
}
.child > .said + .facts {
  margin-top: 0;
}
.fact {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--secondary-text-color);
  white-space: nowrap;
}
.fact .symbol {
  width: 18px;
  height: 18px;
}
/* The last seven days below the bedtime: one button over the whole width, the
   bars share what the word and the value leave. */
.week-chart {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2);
  width: 100%;
  min-height: 44px;
  padding: 8px 0 0;
  margin: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.week-graph {
  flex: 1 1 140px;
  min-width: 0;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
}
.week-graph .day {
  display: grid;
  grid-template-rows: 34px auto;
  min-width: 0;
  color: var(--secondary-text-color);
  font-size: 12px;
  text-align: center;
}
.week-graph .letter {
  min-height: 1.3em;
}
.week-graph .day.today {
  color: var(--accent-text);
  font-weight: 700;
}
.week-graph .column {
  display: flex;
  align-items: flex-end;
  min-width: 0;
  border-bottom: 1px solid var(--divider-color);
}
.week-graph .column > i {
  display: block;
  opacity: 0.6;
  width: 100%;
  min-height: 2px;
  border-radius: 3px 3px 0 0;
  background: currentColor;
}
.week-graph .day.pending .column > i {
  opacity: 0;
}
.week-graph .column > i.unknown-area {
  background: repeating-linear-gradient(135deg, var(--soft-strong) 0 2px, transparent 2px 8px);
}
/* The word above its value, both right-aligned and never wrapped, so the bars
   of all cards are equally wide; the arrow stands beside the two. */
.week-side {
  flex: none;
  display: grid;
  grid-template-columns: auto auto;
  align-items: center;
  column-gap: 6px;
  color: var(--secondary-text-color);
  white-space: nowrap;
}
.week-side > .small {
  grid-area: 1 / 1;
  justify-self: end;
}
.week-side > .week-value {
  grid-area: 2 / 1;
  justify-self: end;
  color: var(--primary-text-color);
}
.week-side > .what {
  grid-area: 1 / 2 / 3 / 3;
}
.week-chart.pending {
  cursor: default;
}
.week-chart.pending .week-side {
  opacity: 0;
}
/* A row per device: its name, its time or the lock, and the round buttons
   for it, a divider between rows. The line wraps before anything is wider
   than the box; the note of Lock and the answers stand below their row. */
.dev {
  display: grid;
  border-top: 1px solid var(--divider-color);
  margin-bottom: var(--s2);
}
.dev-row {
  display: grid;
  align-content: center;
  gap: var(--s1);
  min-height: 56px;
  padding: 6px 0;
}
.dev-row + .dev-row {
  border-top: 1px solid var(--divider-color);
}
.dev-row > .lock-note,
.dev-row > .answer:not(:empty) {
  margin: 0;
}
.dev-line {
  display: flex;
  align-items: center;
  gap: var(--s2);
  flex-wrap: wrap;
  min-height: 44px;
}
.dev-text {
  display: grid;
  flex: 1 1 0;
  min-width: 0;
}
.dev-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.dev-buttons {
  display: inline-flex;
  gap: var(--s2);
}
/* Which device gets the time: the choice of the family design, whose items
   may wrap and whose names may break, as they are typed in Family Link. */
.on-which {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s2);
  min-width: 0;
}
.on-which > .small {
  flex: none;
}
/* On the surface of spending, so on the colour of the card, as in the design. */
.choice.devices {
  flex: 1 1 auto;
  flex-wrap: wrap;
  min-width: 0;
  border-radius: var(--part);
  background: var(--card-background-color);
}
.choice.devices > button {
  min-width: 0;
  border-radius: var(--part);
  padding: 6px 14px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.dev-buttons .symbol {
  width: 24px;
  height: 24px;
}
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}
/* Only what people typed may break inside a word: a name. */
.who > h3 {
  flex: 1 1 0;
  min-width: 0;
  hyphens: auto;
  overflow-wrap: anywhere;
}
/* The photo (the shared .face of design.js) inside a ring of 76 px: a pale
   track in the colour of the child and, while time runs, the share of it that
   is left. The ring is 72 units wide, its stroke 6 wide inside r 33. */
.ring {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
}
.ring > .arc {
  position: absolute;
  inset: 0;
  width: 76px;
  height: 76px;
}
.ring .track {
  stroke: var(--c);
  opacity: 0.22;
}
:host(.dark) .ring .track {
  opacity: 0.35;
}
.ring .open {
  stroke: var(--c);
}
.ring[data-bare] {
  width: 60px;
  height: 60px;
}
.ring .face {
  position: relative;
  width: 60px;
  height: 60px;
  border-width: 0;
}
.ring .face > .person {
  width: 60px;
  height: 60px;
  border-radius: 0;
  font-size: 26px;
}
/* A lock at the bottom right, when every device of the child is locked. */
.badge {
  position: absolute;
  right: 0;
  bottom: 0;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--card-background-color);
  box-shadow: 0 0 0 2px var(--c);
}
.badge .symbol {
  width: 16px;
  height: 16px;
}
.locked {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1);
  max-width: 100%;
}
/* The expression behind "locked" (#93) wraps instead of widening the card. */
.locked .quip,
h2 .quip {
  min-width: 0;
  overflow-wrap: break-word;
}
.locked .symbol {
  width: 16px;
  height: 16px;
}
/* The balance at the left, the answer to − and + beside it, the two buttons
   together at the right. The answer has its place even when empty, so
   nothing moves when it comes or goes (an empty answer is out of the flow
   in design.css, so the room comes from the grid); an error stands above the buttons
   instead (page-today.js). A number and its word never break. */
.amount {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: "balance answer plus-minus";
  align-items: center;
  gap: var(--s2);
  margin: var(--s2) 0;
}
.balance {
  grid-area: balance;
  display: flex;
  align-items: center;
  gap: var(--s1);
  white-space: nowrap;
  overflow-wrap: normal;
}
.balance > .purse {
  flex: none;
  width: 44px;
  height: 44px;
}
.balance > .number {
  font-size: 40px;
  line-height: 1;
}
.amount > .answer {
  grid-area: answer;
  margin: 0;
  min-height: 1.3em;
  font-size: 13px;
  line-height: 1.3;
  white-space: nowrap;
}
/* Three digits of balance push the buttons down, not out of the box. */
.plus-minus {
  grid-area: plus-minus;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  min-width: 0;
  gap: var(--s2);
}
/* The outline nut says there is nothing to use. */
.nut svg.off path {
  fill: none;
  stroke: var(--secondary-text-color);
  opacity: 0.6;
}
/* A box too narrow for the answer beside the number (the number, about
   65 px of answer, − and +) keeps a line below them free for it. */
@container child (max-width: 299px) {
  .amount {
    grid-template-areas: "balance . plus-minus" "answer answer answer";
    grid-template-rows: auto 1.3em;
  }
}
.plus-minus .symbol {
  width: 24px;
  height: 24px;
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
/* Symbol and word of a button on one line, at the same height. */
.button .what {
  flex: none;
  align-items: center;
  color: inherit;
}
/* In the card, below the balance: the slider with its number, its note, a
   button per use or the question about pocket money, and their answer. The
   slider takes the room its number leaves. */
.spend {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px;
  border-radius: var(--part);
  background: var(--soft);
  min-width: 0;
}
.spend > .actions,
.spend > .answer {
  margin-top: 0;
}
.line1 {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
}
.slider {
  min-width: 0;
}
.slider input {
  flex: 1 1 auto;
  min-width: 0;
}
/* The hazelnut and the number, room for three digits. */
.nut {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 46px;
  justify-content: flex-end;
  font-size: 18px;
  font-weight: 600;
  white-space: nowrap;
}
.nut svg {
  flex: none;
  width: 22px;
  height: 22px;
}
/* The handle is a nut. It sits on the surface of the spend area, so it has
   a higher rank than the round one of design.js. */
.spend input[type="range"]::-webkit-slider-thumb {
  width: 36px;
  height: 38px;
  margin-top: -16px;
  border-radius: 0;
  background: ${NUT_THUMB} center / contain no-repeat;
}
.spend input[type="range"]::-moz-range-thumb {
  width: 36px;
  height: 38px;
  border-radius: 0;
  background: ${NUT_THUMB} center / contain no-repeat;
}
.spend input[type="range"]:disabled {
  cursor: default;
  opacity: 0.5;
}
/* On the surface the second button is the colour of the card, so both read
   as buttons; the filled one keeps its own. */
.pair .button:nth-child(2):not(.main),
.spend .confirm .button:not(.main) {
  background: var(--card-background-color);
}
/* The two uses beside each other, equally wide. */
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.pair .button {
  min-width: 0;
  justify-content: center;
  gap: var(--s1);
  white-space: normal;
}
.pair .button .symbol {
  width: 20px;
  height: 20px;
}
/* The buttons of every box are as wide as their words. */
.child .actions .button {
  flex: 0 1 auto;
}
.confirm {
  display: grid;
  gap: var(--s2);
}
.confirm p {
  font-weight: 600;
}
/* A button may wrap between words, never inside one: no narrower than its
   longest word, so the row wraps instead. */
.actions .button {
  flex: 1 1 auto;
  white-space: normal;
  overflow-wrap: normal;
  word-break: normal;
  hyphens: manual;
}
/* Buttons in a box are as wide as their words, not as the box. */
.actions.fit .button {
  flex: 0 1 auto;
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

/* A busy button says what is going on, in place of its words. Only the
   words shown take room: the button is as wide as what it says now, and may
   grow while it works. */
.words > [aria-hidden="true"] {
  display: none;
}

/* design.js hides only a symbol that is a direct child of a busy button; ours
   stands in span.what, in the round buttons and the buttons of a use. */
.button[data-busy="true"] > .what {
  display: none;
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
   the week with the apps in one third. The week comes first in the page
   (page-activity.js); dense puts the bookings left of it in the same row.
   The two columns need about 760 px of page (measured with the sidebar of
   Home Assistant open, #62); below that, and on a narrow screen, one column
   with the week first. */
.activity {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  grid-auto-flow: row dense;
  align-items: start;
}
.activity > :not(.bookings):not(.side) {
  grid-column: 1 / -1;
}
.activity > .bookings {
  grid-column: 1;
}
.activity > .side {
  grid-column: 2;
}
@container page (max-width: 759px) {
  .activity {
    grid-template-columns: minmax(0, 1fr);
  }
  .activity > .bookings,
  .activity > .side {
    grid-column: 1 / -1;
  }
}
.narrow .activity {
  grid-template-columns: minmax(0, 1fr);
}
.narrow .activity > .bookings,
.narrow .activity > .side {
  grid-column: 1 / -1;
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
.days > .day + .day {
  margin-top: var(--s4);
}
.day-title {
  margin-bottom: var(--s2);
}
.day-title + .row {
  border-top: 0;
}
/* Read by screen readers, not seen: "+1 Nux" for the "+1" shown. */
/* Statistics (stats-blocks.js): Later is the arrow of Earlier turned around;
   the average is a dashed line in the text colour; the chart takes the focus. */
.pager .symbol.flip {
  transform: scaleX(-1);
}
.bars > .area > .average {
  position: absolute;
  left: 0;
  right: 0;
  bottom: var(--v);
  border-top: 2px dashed var(--primary-text-color);
  pointer-events: none;
}
.bars:focus-visible {
  outline-offset: 2px;
}
.bars .column {
  cursor: pointer;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
/* This week: the days as a small line below the title. Per child the
   letter, the name at the left and the Nuces spent at the right, the bar in
   its colour on a line of its own below them, so the name has the width of
   the box; the small line below from the name on. */
.week > .week-days {
  margin: calc(-1 * var(--s1)) 0 12px;
}
.week-list {
  display: grid;
  gap: 12px;
}
.week-child {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s1) var(--s2);
  min-width: 0;
}
.week-child > .name {
  overflow-wrap: anywhere;
}
.week-child > .bar {
  grid-row: 2;
  grid-column: 2 / -1;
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

/* Setup: two columns of boxes, one below the other on a narrow screen. The
   second line of an area sits under its name, and a row that leads on is a button over its whole width. */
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
  min-width: 0;
  overflow-wrap: anywhere;
}
.setup .row.link {
  text-align: start;
}
.setup .row .round {
  color: var(--accent-text);
}
.pairs {
  display: flex;
}
.pairs .person + .person {
  margin-left: -12px;
  box-shadow: 0 0 0 2px var(--card-background-color);
}
.row.pale > :not(.control) {
  opacity: 0.6;
}
h3.sub {
  font-size: 16px;
  margin: 16px 0 0;
}
.setup .problem-line {
  color: var(--error-color);
  font-weight: 600;
}
.setup .box > h2:focus {
  outline: none;
}
.setup-page .row.ask > .text {
  display: grid;
  gap: var(--s2);
}

/* Setup, a child: the form of name and colour, and the ten colours. */
.form { display: grid; gap: 16px; max-width: 640px; }
.colors { display: flex; flex-wrap: wrap; gap: 4px; }
.child-main { display: grid; gap: var(--s3); }
.colors button { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; }
.colors button[aria-checked="true"] { box-shadow: inset 0 0 0 2px var(--primary-text-color); }
.colors i { width: 30px; height: 30px; border-radius: 50%; }
.child-page .end {
  display: grid;
  gap: var(--s2);
  margin-top: var(--s3);
}

/* Setup, step by step: the choice at the top, the marks, one box per step. */
.guide .parents {
  grid-template-columns: minmax(0, 1fr);
}
.guide .actions .button {
  flex: 0 1 auto;
}
.guide {
  display: grid;
  gap: var(--s3);
  min-width: 0;
}
.guide .box > h2:focus,
.guide .status:focus {
  outline: none;
}
.guide .step .rows,
.guide .end-of-steps .rows {
  min-width: 0;
}
/* "What is set": the button stays beside the text in every row; the text
   column shrinks instead of pushing the button below (the letters of the
   parents make that row wider than the others). */
.guide .end-of-steps .row.setting > .text {
  flex: 1 1 0;
  min-width: 0;
}
.guide .end-of-steps {
  display: grid;
  gap: var(--s3);
}
.guide .row.problem .small {
  color: var(--error-color);
  font-weight: 600;
}
.ways .step-of {
  margin-inline-start: auto;
}
/* "Step 3 of 4" stays beside the title, also in German at 360 px; the title
   gives way. */
.way-back > .small {
  flex: none;
  white-space: nowrap;
}
/* Step 3: the devices of a child are indented with a line at the left, at
   most 20 px. */
.guide .row.device,
.guide .device-none {
  margin-inline-start: min(20px, 4vw);
  border-inline-start: 2px solid var(--divider-color);
}
/* A row is as wide as the list (design.css), so the indent has to come off. */
.guide .rows > .row.device {
  width: calc(100% - min(20px, 4vw));
}
.guide .rows > .row.device > :first-child {
  margin-inline-start: var(--s2);
}
.guide .device-none {
  margin-block: 0;
  padding: var(--s2);
  color: var(--secondary-text-color);
}
/* Adding a child: the users to choose from, one radio each. */
.guide .picks {
  display: grid;
  min-width: 0;
}
.guide .pick {
  text-align: start;
}
.guide .pick > i {
  width: 22px;
  height: 22px;
  flex: none;
  margin-inline-start: auto;
  border-radius: 50%;
  box-shadow: inset 0 0 0 2px var(--secondary-text-color);
}
.guide .pick[aria-checked="true"] > i {
  background: var(--primary-color);
  box-shadow: inset 0 0 0 5px var(--card-background-color), 0 0 0 2px var(--primary-color);
}
/* Statistics of one child (page-statistics.js). Two thirds and one third
   while they fit side by side, else one below the other; names shrink and break, rows may wrap. The heat
   grid, its cells and the photo are the classes of design.js. */
.stats-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
  align-items: flex-start;
  margin-top: var(--s3);
}
.stats-grid > * {
  flex: 1 1 100%;
  min-width: 0;
}
.stats-grid > .two-thirds {
  flex: 2 1 384px;
}
.stats-grid > .third {
  flex: 1 1 192px;
}
.statistics > .period {
  margin-top: var(--s3);
}
.statistics .chips {
  min-width: 0;
}
.chip {
  min-width: 0;
}
.chip-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.chip .face > .person {
  width: 28px;
  height: 28px;
  font-size: 14px;
}
.statistics .stat {
  min-width: 0;
}
.statistics .stat > span {
  min-width: 0;
}
.released {
  margin: var(--s2) 0 0;
}
.released .small {
  display: block;
}
.values {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  margin-top: 4px;
  font-size: 12px;
  text-align: center;
  color: var(--secondary-text-color);
  font-variant-numeric: tabular-nums;
}
.values > span {
  min-width: 0;
}
.no-data {
  display: grid;
  place-items: center;
  min-height: 120px;
  margin-top: var(--s3);
  border-radius: 8px;
  color: var(--secondary-text-color);
}
.no-data > span {
  padding: 4px 10px;
  border-radius: 99px;
  background: var(--card-background-color);
}
.device-shares {
  display: grid;
  gap: 12px;
}
.device-share {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 12px;
}
.device-name {
  flex: 1 1 100px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.device-share > .value {
  flex: none;
  font-weight: 600;
}
.device-share > .bar {
  flex: 1 1 100%;
}
.stat > .number.nut {
  min-width: 0;
  justify-content: flex-start;
  /* The size of .number: .nut comes later and would make it 18px. */
  font-size: 32px;
}
.stat > .number.nut svg {
  width: 1em;
  height: 1em;
}
.app-list {
  display: grid;
  gap: 12px;
}
.app-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 12px;
}
.app-name {
  flex: 1 1 100px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.app-row > .value {
  flex: none;
  font-weight: 600;
}
.app-row > .bar,
.app-row > .app-note {
  flex: 1 1 100%;
  min-width: 0;
}
.bars > .area > .series {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  overflow: visible;
  pointer-events: none;
}
.bars .series polyline {
  fill: none;
  stroke: var(--primary-color);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
.stats-grid .heat {
  grid-template-columns: auto repeat(24, minmax(0, 1fr));
}
.heat .hour,
.heat .day-name {
  min-width: 0;
  white-space: nowrap;
}
.heat .hour {
  overflow: visible;
}
.heat button.cell {
  min-width: 0;
  padding: 0;
  border: 0;
  cursor: pointer;
}
.heat button.cell.unknown-area {
  background-color: transparent;
}
.heat button.cell:focus-visible {
  outline-offset: 1px;
}
.stats-failed {
  margin-top: var(--s3);
}
`;
