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
[role='tab'] {
  flex: 1 1 0;
  min-width: 0;
  padding: 12px 4px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 14px;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  overflow-wrap: anywhere;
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
`;
