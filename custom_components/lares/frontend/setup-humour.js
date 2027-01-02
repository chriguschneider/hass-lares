// The last row of the box "This page" in Setup (ADR-0008, #93): the switch
// that ends the jokes of the page, with the drawing of the joke beside it.
// `plain` is stored for the whole household (`lares/setup/humour`); the server
// checks who may change it, the page only asks and shows.

import { answerLine, element, settingRow, showAnswer, switchControl } from './blocks.js';
import { errorCode, errorText } from './page-today.js';

const SVG = 'http://www.w3.org/2000/svg';
// How long the joke laughs before it is locked away.
export const LAUGH_MS = 800;

export function humourMessage(plain) {
  return { type: 'lares/setup/humour', plain };
}

// Built with createElementNS, not as markup.
const PATHS = [
  ['', 'M4 2.5h11l5 5v14H4zM15 2.5v5h5'],
  ['grin', 'M8.5 11.2l1.3-1.4 1.3 1.4M13 11.2l1.3-1.4 1.3 1.4M8 14.2h8c-.4 2.8-2 4.3-4 4.3s-3.6-1.5-4-4.3z'],
  ['censored', 'M6.5 10.4h11M6.5 14.4h11'],
  ['straight', 'M9 18.7h6'],
];

/** The drawing of the joke; `data-state` is open, laughing or locked. */
export function jokeDrawing(state = 'open') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'joke');
  svg.setAttribute('data-state', state);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [name, d] of PATHS) {
    const path = document.createElementNS(SVG, 'path');
    if (name) path.setAttribute('class', name);
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function reducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
}

export class HumourRow {
  /** ``callWS`` sends a message; ``getTexts()`` the current texts. */
  constructor(callWS, getTexts) {
    this._callWS = callWS;
    this._getTexts = getTexts;
    this._plain = false;
    this._seq = 0;
    this._timer = null;
    this.drawing = jokeDrawing('open');
    this.switch = switchControl({ label: '', checked: false, onChange: (value) => this._change(value) });
    this._row = settingRow({ lead: this.drawing, name: '', small: '', control: this.switch.el });
    this._answer = answerLine();
    this.el = element('div', 'humour');
    this.el.append(this._row.el, this._answer);
  }

  get plain() {
    return this._plain;
  }

  /** The household's value from the view; ignored while a change is on its way. */
  update(plain, texts) {
    const t = texts.setup;
    this._row.update(t.humourName, t.humourSmall);
    this.switch.update(this._plain, t.humourName);
    if (this._busy || plain === this._plain) return;
    this._plain = plain === true;
    this.switch.set(this._plain);
    this._draw(this._plain ? 'locked' : 'open');
  }

  _draw(state) {
    this._clear();
    this.drawing.setAttribute('data-state', state);
  }

  _clear() {
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
  }

  async _change(value) {
    const texts = this._getTexts();
    const previous = this._plain;
    const seq = ++this._seq;
    this._plain = value;
    this._busy = true;
    // Saved at once, not after the laugh.
    const saving = this._callWS(humourMessage(value));
    if (!value) this._draw('open');
    else if (reducedMotion()) this._draw('locked');
    else {
      this._draw('laughing');
      this._timer = setTimeout(() => {
        this._timer = null;
        this.drawing.setAttribute('data-state', 'locked');
      }, LAUGH_MS);
    }
    try {
      await saving;
      if (seq !== this._seq) return;
      showAnswer(this._answer, { text: value ? texts.setup.humourOn : texts.setup.humourOff, tone: 'ok' });
    } catch (error) {
      if (seq !== this._seq) return;
      // Switch and drawing go back, with a plain sentence; the focus stays.
      this._plain = previous;
      this.switch.set(previous);
      this._draw(previous ? 'locked' : 'open');
      showAnswer(this._answer, { text: errorText(errorCode(error) ?? 'other', texts), tone: 'error' });
    } finally {
      if (seq === this._seq) this._busy = false;
    }
  }
}
