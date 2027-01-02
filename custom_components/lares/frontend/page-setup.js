// The tab Setup (ADR-0006, ADR-0008): what belongs to whom, and the pages
// behind it. `/lares/setup` is the overview, `/lares/setup/parents` the
// parents, `/setup/child/<id>` a child and `.../look` its name and colour,
// `/setup/rule/nux` and `/setup/rule/limit` the rules for everybody;
// later pages add an entry to SETUP_PAGES and need no other change in the
// routing.
//
// Only parents see the tab, and an administrator while there is no parent
// (`access: "setup"`, ADR-0004): then the parents are the only page. The
// server refuses everything else. setupModel() decides what the overview
// shows, SetupView puts it into the DOM, so every rule can be tested in Node.

import {
  button,
  element,
  focusedIn,
  leadRow,
  personLetter,
  roundSymbol,
  settingRow,
} from './blocks.js';
import { formatDateTime } from './page-activity.js';
import {
  EmptyState,
  Placeholder,
  SETTINGS_PATH,
  childColor,
  errorCode,
  errorText,
  letterOf,
} from './page-today.js';
import { STEP_COUNT, storedStep } from './first-time.js';
import { ChildPage, devicesCount, tabletsOf } from './setup-child.js';
import { HumourRow } from './setup-humour.js';
import { ParentsPage, parentColor } from './setup-parents.js';
import { RulesPage, rulesSummary } from './setup-rules.js';
import { AddChildPage, StepsPage } from './setup-steps.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export function setupMessage() {
  return { type: 'lares/setup' };
}

// -- the addresses below /setup -------------------------------------------------

// A pattern is a list of segments; ":name" takes whatever stands there.
export const SETUP_PAGES = [
  { name: 'overview', pattern: ['overview'] },
  // /start/1 to /start/4 and /start/done: the steps (#91)
  { name: 'start', pattern: ['start', ':step'] },
  // /add is the first of three steps; the child is there from step 2 on (#92)
  { name: 'add', pattern: ['add'] },
  { name: 'add', pattern: ['add', ':id', ':step'] },
  { name: 'parents', pattern: ['parents'] },
  { name: 'child', pattern: ['child', ':id'] },
  { name: 'look', pattern: ['child', ':id', 'look'] },
  { name: 'nux', pattern: ['rule', 'nux'] },
  { name: 'limit', pattern: ['rule', 'limit'] },
];

/**
 * Which page of Setup an address points to. `path` is the part after the
 * panel prefix ("/setup/parents"). An address that is no page leads to the
 * overview. `canonical` is the address of the page found, relative to
 * "/setup", so the caller can replace one that differs.
 */
export function resolveSetupPath(path) {
  const segments = String(path ?? '').split('/').filter(Boolean).slice(1);
  for (const page of SETUP_PAGES) {
    if (page.pattern.length !== segments.length) continue;
    const params = {};
    const fits = page.pattern.every((part, i) =>
      part.startsWith(':') ? ((params[part.slice(1)] = segments[i]), true) : part === segments[i],
    );
    // Only the four steps and the end are pages; any other address is none.
    if (fits && page.name === 'start' && !new RegExp(`^([1-${STEP_COUNT}]|done)$`).test(params.step)) continue;
    // A child is added in steps 2 and 3 and ends at "done".
    if (fits && page.name === 'add' && params.step !== undefined && !/^([23]|done)$/.test(params.step)) continue;
    if (fits) return { page: page.name, params, canonical: segments };
  }
  return { page: 'overview', params: {}, canonical: [] };
}

/** The address of a page of Setup, from the prefix of the panel. */
export function setupPath(prefix, ...segments) {
  return ['', String(prefix || '/lares').split('/').filter(Boolean).join('/'), 'setup', ...segments].join('/');
}

function listOf(names, locale) {
  const language = typeof locale === 'string' ? locale : (locale?.language ?? 'en');
  try {
    return new Intl.ListFormat(language, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** The line of Family Link: the last value, or that there is none yet. */
export function connectionLine(connection, texts, locale) {
  const s = texts.setup;
  const time = connection.last_value ? formatDateTime(connection.last_value, locale) : '';
  return time ? fill(s.lastValue, { time }) : s.noValueYet;
}

export const INITIAL_STATE = Object.freeze({
  data: undefined, // undefined while loading
  failed: null, // the code of the failure
});

/**
 * Everything the overview shows, from the server's view and what was loaded.
 * `to` names where a row leads: `{ page: 'parents' }` is a page of Setup, a
 * `path` is a page of Home Assistant.
 */
export function setupModel(view, state, texts, locale) {
  const s = texts.setup;
  const t = texts.today;
  if (view === undefined) return { loading: true };
  const settings = { text: t.openSettings, path: SETTINGS_PATH };
  if (view === null) return { empty: { text: t.notLoaded, action: settings } };
  // Without a parent the only page is the parents (SetupView).
  if (view.access === 'setup') return { parentsOnly: true };
  // The server refuses anybody else; the page does not even ask.
  if (view.parent !== true) return { empty: { text: s.onlyParents } };
  if (state.failed) {
    return { error: { what: s.failed, why: errorText(state.failed, texts), retry: texts.tryAgain } };
  }
  const data = state.data;
  if (data === undefined) return { loading: true };
  const admin = data.admin === true;
  const byId = new Map((view.children ?? []).map((child) => [child.id, child]));

  const children = data.children.map((child, index) => {
    const known = byId.get(child.id);
    // A child that waits leads on to its step 2 (#92).
    const waiting = child.waiting === true;
    return {
      key: 'child',
      id: child.id,
      name: child.name,
      letter: letterOf(child.name),
      color: childColor(known?.color ?? child.color ?? index),
      small: waiting ? s.notFinished : devicesCount(tabletsOf(child).length, texts),
      pale: waiting,
      // Every parent changes a child on the page (ADR-0008).
      to: waiting ? { page: 'add', id: child.id } : { page: 'child', id: child.id },
    };
  });
  // Colours as on the page of the parents: their position in the list there,
  // which is by name, parents first (setup-parents.js). Compared by code point
  // like the server's casefold sort (setup_commands.py), not by locale.
  const byName = (name) => name.toLowerCase();
  const parentNames = [...data.parents].sort((a, b) => (byName(a) < byName(b) ? -1 : byName(a) > byName(b) ? 1 : 0));
  const connection = data.connection;
  return {
    rules: rulesSummary(view, texts, locale),
    family: {
      title: s.familyTitle,
      parents: {
        name: s.parentsRow,
        letters: parentNames.map((name, index) => ({ letter: letterOf(name), color: parentColor(index) })),
        small: data.parents.length ? fill(s.parentsMay, { names: data.parents.join(', ') }) : s.noParents,
        to: { page: 'parents' },
      },
      children,
      // Every parent adds a child on the page, in three steps (#92).
      add: { text: s.addChild, to: { page: 'add' } },
      note: null,
    },
    connections: {
      title: s.connectionsTitle,
      familyLink: connection.available
        ? {
            name: s.familyLink,
            status: connection.problem ? 'problem' : 'ok',
            line: connectionLine(connection, texts, locale),
            problem: connection.problem ? s.connectionProblem : null,
          }
        : null,
      none: connection.available ? null : s.connectionNone,
    },
    thisPage: {
      title: s.thisPageTitle,
      who: { name: s.whoSees, small: s.parentsAndChildren, to: { page: 'parents' } },
      settings: admin ? settings : null,
      // In the model so the box is built again when another device changes it.
      plain: view.plain === true,
    },
  };
}

// -- the DOM ----------------------------------------------------------------

/** The tab in a container; ``options`` as for TodayView. */
export class SetupView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._state = { ...INITIAL_STATE };
    this._requests = 0;

    this.root = element('div', 'view setup');
    this._placeholder = new Placeholder(['week', 'week']);
    this._empty = new EmptyState(options.icon, options.navigate);

    this._error = element('div', 'problem-box');
    this._what = element('strong');
    this._why = element('p', 'small');
    this._retry = button('button', () => this._load());
    const actions = element('div', 'actions');
    actions.append(this._retry);
    this._error.append(this._what, this._why, actions);

    this._overview = element('div', 'setup-page overview');
    this._boxes = element('div', 'columns');
    this._overview.append(this._boxes);

    // At the top of the overview and the steps: how to set up.
    this._ways = element('div', 'ways');
    this._choice = element('div', 'choice');
    this._choice.setAttribute('role', 'radiogroup');
    this._overviewWay = button('', () => this._choose('overview'));
    this._stepsWay = button('', () => this._choose('start'));
    for (const radio of [this._overviewWay, this._stepsWay]) radio.setAttribute('role', 'radio');
    this._choice.append(this._overviewWay, this._stepsWay);
    this._choice.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault?.();
      const toSteps = event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'End';
      this._choose(toSteps ? 'start' : 'overview');
    });
    this._ways.append(this._choice);
    this.root.append(this._ways);

    // Kept between renders: the overview is rebuilt, the switch is not.
    this._humour = new HumourRow(callWS, () => this._texts);
    this._parents = new ParentsPage(this.root, callWS, options);
    this._steps = new StepsPage(this.root, callWS, options);
    // "Step n of m" stands at the end of the row of the choice.
    this._ways.append(this._steps.stepOf);
    this._add = new AddChildPage(this.root, callWS, options);
    this._child = new ChildPage(this.root, callWS, options);
    this._rules = new RulesPage(this.root, callWS, options);
    this.root.append(this._placeholder.el, this._empty.el, this._error, this._overview);
    container.append(this.root);
  }

  /**
   * Called with every new view from the server and when the tab or the page
   * changes. `route`: `{ prefix, path }` as Home Assistant sends it.
   */
  update(view, texts, locale, active, route) {
    let resolved = resolveSetupPath(route?.path ?? '/setup');
    const changed = view !== this._view || active !== this._active;
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._active = active;
    this._base = setupPath(route?.prefix);
    // While the setup is not done, the bare address opens the steps at the
    // stored step; /setup/overview is the overview. Replaced, so back does not
    // return to it.
    const bare = resolved.page === 'overview' && resolved.canonical.length === 0;
    if (active && bare && view?.parent === true && view.setup?.done === false) {
      const step = storedStep(view);
      resolved = { page: 'start', params: { step: String(step) }, canonical: ['start', String(step)] };
      if (this._redirected !== route?.path) {
        this._redirected = route?.path;
        this._navigate?.({ path: `${this._base}/start/${step}`, replace: true });
      }
    }
    // Without a parent the first step is the only page, whatever the address.
    let page = resolved.page;
    if (view?.access === 'setup') {
      page = 'start';
      resolved = { page, params: { step: '1' }, canonical: ['start', '1'] };
    }
    const before = this._page;
    this._params = resolved.params;
    this._page = active ? page : null;
    this._render();
    // Loaded only while the tab is open, and again after every view (every
    // minute), so the last value stays current.
    if (active && changed && view?.parent === true) this._load();
    // A page opened from another one starts with the focus on its title; a
    // page that is only reloaded keeps the focus where it is.
    if (before && this._page && before !== this._page) {
      // The way chosen at the top keeps the focus on its own button.
      if (this._keepFocus) this._focusWay();
      else this._focusTitle(this._page);
    }
    this._keepFocus = false;
  }

  _focusWay() {
    (this._page === 'start' ? this._stepsWay : this._overviewWay).focus?.();
  }

  // The choice at the top: the overview, or the steps at the stored step.
  _choose(way) {
    const path = way === 'start' ? `${this._base}/start/${storedStep(this._view)}` : `${this._base}/overview`;
    const current = this._page === 'start' ? 'start' : 'overview';
    if (way === current) {
      this._focusWay();
      return;
    }
    this._keepFocus = true;
    this._navigate?.({ path });
  }

  _focusTitle(page) {
    if (page === 'parents') this._parents.focusTitle();
    else if (page === 'child' || page === 'look') this._child.focusTitle();
    else if (page === 'nux' || page === 'limit') this._rules.focusTitle();
    else if (page === 'start') this._steps.focusTitle();
    else if (page === 'add') this._add.focusTitle();
    else this._overviewTitle?.focus?.();
  }

  async _load() {
    const request = ++this._requests;
    let state;
    try {
      state = { data: await this._callWS(setupMessage()), failed: null };
    } catch (error) {
      state = { data: this._state.data, failed: errorCode(error) ?? 'other' };
    }
    if (request !== this._requests) return;
    this._state = state;
    this._render();
  }

  _lead(to) {
    if (!to) return;
    if (to.page === 'parents') this._navigate?.({ path: `${this._base}/parents` });
    else if (to.page === 'child') this._navigate?.({ path: `${this._base}/child/${to.id}` });
    else if (to.page === 'add') this._navigate?.({ path: to.id ? `${this._base}/add/${to.id}/2` : `${this._base}/add` });
    else if (to.page === 'nux' || to.page === 'limit') this._navigate?.({ path: `${this._base}/rule/${to.page}` });
    else this._navigate?.(to);
  }

  _render() {
    if (!this._texts) return;
    const view = this._view;
    const texts = this._texts;
    const model = setupModel(view, this._state, texts, this._locale);
    this._model = model;
    const parentsPage = this._page === 'parents' && (model.parentsOnly === true || view?.parent === true);
    // The parents page needs nothing of the overview but the right to see
    // the settings (admin).
    this._parents.update({
      view,
      texts,
      locale: this._locale,
      active: Boolean(parentsPage),
      admin: view?.access === 'setup' ? view.admin === true : this._state.data?.admin === true,
      base: this._base,
    });

    // A child's page stays through a reload, when the view is null for a
    // moment; it needs the data of Setup, for which the placeholder waits.
    const childPage =
      (this._page === 'child' || this._page === 'look') &&
      (view?.parent === true || (view === null && this._child.alive));
    const childShown = childPage && this._state.data !== undefined;
    this._child.update({
      view,
      texts,
      locale: this._locale,
      active: childShown,
      page: this._page,
      id: this._params?.id,
      data: this._state.data,
      base: this._base,
      reload: () => this._load(),
    });
    // The rules need nothing of the data of Setup, only the view.
    const rulesPage =
      (this._page === 'nux' || this._page === 'limit') &&
      !model.parentsOnly &&
      (view?.parent === true || (view === null && this._rules.alive));
    this._rules.update({
      view,
      texts,
      locale: this._locale,
      active: Boolean(rulesPage),
      page: this._page,
      base: this._base,
    });
    // The steps: the first needs nothing but the view, the others the data of
    // Setup; without a parent the first is the only page.
    const setupOnly = view?.access === 'setup';
    const stepsPage =
      this._page === 'start' &&
      (setupOnly || view?.parent === true || (view === null && this._steps.alive));
    // Adding a child: step 1 needs nothing of the data, the others wait for it.
    const addPage = this._page === 'add' && !setupOnly && (view?.parent === true || (view === null && this._add.alive));
    this._add.update({
      view,
      texts,
      locale: this._locale,
      active: Boolean(addPage),
      id: this._params?.id,
      step: this._params?.step ?? '1',
      data: this._state.data,
      base: this._base,
      admin: this._state.data?.admin === true,
      reload: () => this._load(),
    });
    const addWait = addPage && this._params?.id !== undefined && this._state.data === undefined;
    const stepKey = setupOnly ? '1' : this._params?.step;
    this._steps.update({
      view,
      texts,
      locale: this._locale,
      active: Boolean(stepsPage),
      step: stepKey,
      data: this._state.data,
      base: this._base,
      admin: setupOnly ? view.admin === true : this._state.data?.admin === true,
      reload: () => this._load(),
    });
    const stepsWait = stepsPage && stepKey !== '1' && this._state.data === undefined;
    const other = parentsPage || childPage || rulesPage || stepsPage || addPage;
    const overviewShown = !model.parentsOnly && !other;
    this._placeholder.show((overviewShown && Boolean(model.loading)) || Boolean(stepsWait) || Boolean(addWait), texts.loading);
    this._empty.show(!other && !model.parentsOnly ? (model.empty ?? null) : null);
    this._renderWays(texts, view, stepsPage, overviewShown && Boolean(model.family));
    this._error.hidden = !(overviewShown && model.error);
    if (overviewShown && model.error) {
      this._what.textContent = model.error.what;
      this._why.textContent = model.error.why;
      this._retry.textContent = model.error.retry;
    }
    const shown = overviewShown && Boolean(model.family);
    this._overview.hidden = !shown;
    if (!shown) return;

    // Built anew only when it changed, so the focus stays on its row.
    const key = JSON.stringify(model);
    if (key === this._overviewKey) return;
    this._overviewKey = key;
    // Rebuilding takes the focus from the row that has it; give it back to the
    // switch, or to the row with the same target. Inside a shadow root
    // `document.activeElement` is the host, so ask the root.
    const focused = focusedIn(this.root);
    const hadFocus = focused === this._humour.switch.el;
    const focusedTarget = [...(this._targets ?? [])].find(([, el]) => el === focused)?.[0];
    this._targets = new Map();
    this._boxes.replaceChildren(this._familyBox(model.family), this._rulesBox(model.rules), this._connectionsBox(model.connections), this._pageBox(model.thisPage));
    if (hadFocus) this._humour.switch.el.focus?.();
    else if (focusedTarget !== undefined) this._targets.get(focusedTarget)?.focus?.();
  }

  // Remembers which row leads where, to give the focus back after a rebuild.
  _track(el, to, slot = '') {
    if (to) this._targets.set(slot + JSON.stringify(to), el);
    return el;
  }

  // The choice at the top of the overview and of the steps.
  _renderWays(texts, view, stepsPage, overview) {
    const show = view?.parent === true && view?.access !== 'setup' && (stepsPage || overview);
    // Without a parent the choice is not offered, but the row still says where
    // the first step stands.
    this._ways.hidden = !(show || stepsPage);
    this._choice.hidden = !show;
    this._choice.setAttribute('aria-label', texts.steps.waysLabel);
    const radios = [
      [this._overviewWay, texts.steps.overview, !stepsPage],
      [this._stepsWay, texts.steps.stepByStep, stepsPage],
    ];
    for (const [radio, text, on] of radios) {
      radio.textContent = text;
      radio.setAttribute('aria-checked', String(Boolean(on)));
      // Roving tabindex: Tab enters the group at the one that is on.
      radio.tabIndex = on ? 0 : -1;
    }
  }

  _box(title) {
    const box = element('section', 'box');
    const heading = element('h2');
    heading.tabIndex = -1;
    heading.textContent = title;
    box.append(heading);
    return { box, heading };
  }

  _familyBox(family) {
    const { box, heading } = this._box(family.title);
    this._overviewTitle = heading;
    const lead = element('div', 'pairs');
    lead.append(...family.parents.letters.map((p) => personLetter(p.letter, p.color)));
    const parents = leadRow({
      lead,
      name: family.parents.name,
      small: family.parents.small,
      onClick: () => this._lead(family.parents.to),
    });
    box.append(this._track(parents.el, family.parents.to));
    for (const child of family.children) {
      const person = personLetter(child.letter, child.color);
      if (child.to) {
        const row = leadRow({ lead: person, name: child.name, small: child.small, onClick: () => this._lead(child.to) });
        if (child.pale) row.el.className = 'row pale';
        box.append(this._track(row.el, child.to));
      } else {
        // Without an arrow: the row leads nowhere for this user.
        const row = settingRow({ lead: person, name: child.name, small: child.small });
        row.control.hidden = true;
        box.append(row.el);
      }
    }
    if (family.add) {
      const actions = element('div', 'actions fit');
      const add = button('button', () => this._lead(family.add.to));
      const words = element('span');
      words.textContent = family.add.text;
      add.append(symbol('plus'), words);
      actions.append(this._track(add, family.add.to));
      box.append(actions);
    }
    if (family.note) {
      const note = element('p', 'small');
      note.textContent = family.note;
      box.append(note);
    }
    return box;
  }

  _rulesBox(rules) {
    const { box } = this._box(rules.title);
    for (const row of [rules.nux, rules.limit]) {
      const made = leadRow({ lead: roundSymbol(row.symbol), name: row.name, small: row.small, onClick: () => this._lead(row.to) });
      box.append(this._track(made.el, row.to));
    }
    return box;
  }

  _connectionsBox(connections) {
    const { box } = this._box(connections.title);
    const link = connections.familyLink;
    if (!link) {
      const none = element('p', 'small');
      none.textContent = connections.none;
      box.append(none);
      return box;
    }
    const mark = element('span', `mark little ${link.status}`);
    mark.append(symbol(link.status === 'problem' ? 'close' : 'check'));
    // The mark stands before the text, as in the design.
    const row = settingRow({ lead: mark, name: link.name, small: link.line });
    row.control.hidden = true;
    box.append(row.el);
    if (link.problem) {
      const problem = element('p', 'problem-line');
      problem.textContent = link.problem;
      box.append(problem);
    }
    return box;
  }

  _pageBox(page) {
    const { box } = this._box(page.title);
    const who = leadRow({ name: page.who.name, small: page.who.small, onClick: () => this._lead(page.who.to) });
    // The same target as the parents row of the family box, so a key of its own.
    box.append(this._track(who.el, page.who.to, 'who'));
    // The last row of the box, in the settings' place below it.
    this._humour.update(this._view?.plain === true, this._texts);
    box.append(this._humour.el);
    if (page.settings) {
      const actions = element('div', 'actions fit');
      const open = button('button plain', () => this._lead(page.settings));
      open.textContent = page.settings.text;
      actions.append(this._track(open, page.settings));
      box.append(actions);
    }
    return box;
  }
}
