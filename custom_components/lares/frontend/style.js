// Styles of the page. Colours come only from the theme variables of Home
// Assistant, so light and dark themes both work; nothing is wider than the
// screen, so a phone 360 px wide does not scroll sideways.

export const STYLE = `
:host {
  display: block;
  min-height: 100%;
  background: var(--primary-background-color);
  color: var(--primary-text-color);
  font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, sans-serif));
  overflow-x: hidden;
}
*, *::before, *::after {
  box-sizing: border-box;
}
header {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--app-header-background-color, var(--primary-color));
  color: var(--app-header-text-color, var(--text-primary-color));
  border-bottom: var(--app-header-border-bottom, none);
}
.toolbar {
  display: flex;
  align-items: center;
  height: var(--header-height, 56px);
  padding: 0 12px;
  gap: 4px;
}
.toolbar h1 {
  margin: 0 0 0 8px;
  font-size: 20px;
  font-weight: 400;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
[role='tablist'] {
  display: flex;
  max-width: 100%;
}
/* Words stay whole: "Einrichtung" broke inside the word at 360 px with
   uppercase and overflow-wrap: anywhere. A longer name takes more room
   instead (flex-basis auto), and all four fit a phone in both languages. */
[role='tab'] {
  flex: 1 1 auto;
  min-width: 0;
  padding: 12px 2px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 14px;
  overflow-wrap: normal;
  word-break: normal;
  hyphens: manual;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0.75;
}
[role='tab'][aria-selected='true'] {
  border-bottom-color: currentColor;
  font-weight: 500;
  opacity: 1;
}
[role='tab']:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -4px;
}
[role='tabpanel'] {
  max-width: 1000px;
  margin: 0 auto;
  padding: 16px;
}
[role='tabpanel']:focus-visible {
  outline: 2px solid var(--primary-color);
}
[role='tabpanel'] h2 {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 400;
}
.empty {
  margin: 0;
  color: var(--secondary-text-color);
}
[hidden] {
  display: none !important;
}
.today {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.summary {
  margin: 0;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.card,
.use {
  min-width: 0;
  padding: 12px;
  border-radius: var(--ha-card-border-radius, 12px);
  border: var(--ha-card-border-width, 1px) solid var(--divider-color);
  background: var(--card-background-color);
  overflow-wrap: anywhere;
}
/* The chosen child: a thicker border, and aria-pressed on its Use button. */
.card[data-chosen='true'] {
  border-color: var(--primary-color);
  border-width: 2px;
}
.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dot {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
}
.card h3,
.use h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 500;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 12px 0;
}
dt {
  color: var(--secondary-text-color);
}
dd {
  margin: 0;
  text-align: end;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.actions button {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--primary-color);
  border-radius: 8px;
  background: none;
  color: var(--primary-color);
  font: inherit;
  cursor: pointer;
}
.actions button.primary {
  background: var(--primary-color);
  color: var(--text-primary-color);
}
.actions button:disabled,
.actions button[aria-disabled='true'] {
  border-color: var(--disabled-color, var(--divider-color));
  background: none;
  color: var(--disabled-text-color, var(--secondary-text-color));
  cursor: not-allowed;
}
.actions button:focus-visible,
.slider input:focus-visible,
.use:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: 2px;
}
.slider {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 12px;
  align-items: center;
  margin-top: 12px;
}
.slider label {
  grid-column: 1 / -1;
}
.slider input {
  width: 100%;
  min-width: 0;
  accent-color: var(--primary-color);
}
.note {
  margin: 12px 0 0;
  color: var(--secondary-text-color);
}
.confirm p {
  margin: 12px 0 0;
  font-weight: 500;
}
.activity {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.filter select,
.more {
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--divider-color);
  border-radius: 8px;
  background: var(--card-background-color);
  color: var(--primary-text-color);
  font: inherit;
}
.more {
  border-color: var(--primary-color);
  color: var(--primary-color);
  cursor: pointer;
}
.filter select:focus-visible,
.more:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: 2px;
}
.bookings,
.lines {
  margin: 0;
  padding: 0;
  list-style: none;
}
.booking {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--divider-color);
  overflow-wrap: anywhere;
}
.booking time,
.booking .by {
  color: var(--secondary-text-color);
  font-size: 14px;
}
.booking .use-kind {
  text-align: end;
  font-weight: 500;
}
.booking .lines {
  grid-column: 1 / -1;
}
.lines li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.week h3 {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 500;
}
.week h4 {
  margin: 0;
  font-size: 18px;
  font-weight: 500;
}
.status {
  margin: 0;
}
.status:empty {
  display: none;
}
.status[data-tone='error'] {
  color: var(--error-color);
}
`;
