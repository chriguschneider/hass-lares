// The page Parents: the switches, what the server refuses, asking before
// switching oneself off, and choosing the first parent (access "setup").
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SetupView, setupModel } from '../custom_components/lares/frontend/page-setup.js';
import {
  USERS_PATH,
  initialSelection,
  orderUsers,
  parentColor,
  parentsMessage,
  usersMessage,
} from '../custom_components/lares/frontend/setup-parents.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;
const ROUTE = { prefix: '/lares', path: '/setup/parents' };

const USERS = [
  { id: 'id-kim', name: 'Kim', role: 'parent', child: null, you: false },
  { id: 'id-robin', name: 'Robin', role: 'parent', child: null, you: true },
  { id: 'id-sam', name: 'Sam', role: null, child: null, you: false },
  { id: 'id-alex', name: 'Alex', role: 'child', child: 'alex', you: false },
];
const VIEW = { access: 'parent', parent: true, children: [] };
const SETUP_VIEW = { access: 'setup', parent: false, children: [], admin: true };
const OVERVIEW = { parents: ['Kim', 'Robin'], children: [], admin: true, connection: { available: false, tablets: 0 } };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('parents: messages and order', () => {
  it('sends the whole list with a command of its own', () => {
    expect(usersMessage()).toEqual({ type: 'lares/setup/users' });
    expect(parentsMessage(['a', 'b'])).toEqual({ type: 'lares/setup/parents', parents: ['a', 'b'] });
    expect(USERS_PATH).toBe('/config/users');
  });

  it('says who can add you again, in both languages', () => {
    expect(en.setup.askYourself).toContain('an administrator in the settings of Lares');
    expect(de.setup.askYourself).toContain('Administrator in den Einstellungen von Lares');
  });

  it('lists parents first, leaves out children, and keeps the order once shown', () => {
    const shuffled = [USERS[2], USERS[0], USERS[3], USERS[1]];
    const first = orderUsers(shuffled, null, initialSelection(shuffled, false));
    expect(first).toEqual({ order: ['id-kim', 'id-robin', 'id-sam'], split: 2 });
    // Sam is switched on: the row stays where it is.
    const later = orderUsers(shuffled, first, new Map([['id-sam', true]]));
    expect(later.order).toEqual(first.order);
    const added = orderUsers([...shuffled, { id: 'id-new', name: 'New', role: null }], first, new Map());
    expect(added.order.at(-1)).toBe('id-new');
  });

  it('starts with only the own switch on while there is no parent', () => {
    const none = USERS.map((user) => ({ ...user, role: user.role === 'child' ? 'child' : null }));
    const selected = initialSelection(none, true);
    expect([...selected].filter(([, on]) => on).map(([id]) => id)).toEqual(['id-robin']);
  });
});

describe('parents: the page', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = async ({ users = USERS, view = VIEW, texts = en, locale = 'en', answer } = {}) => {
    const sent = [];
    const led = [];
    const callWS = async (msg) => {
      sent.push(msg);
      if (msg.type === 'lares/setup') return OVERVIEW;
      if (msg.type === 'lares/setup/users') return { users };
      if (answer) return answer(msg);
      return { access: 'parent' };
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: (action) => led.push(action) });
    setup.update(view, texts, locale, true, ROUTE);
    await settle();
    // Without a parent the first of the steps is the page (#91).
    const page = view.access === 'setup' ? setup._steps._parents : setup._parents;
    return { setup, page, sent, led };
  };
  const all = (page) => [...page.root.visible()];
  const rows = (page) => all(page).filter((el) => String(el.className).startsWith('row setting'));
  const switches = (page) => all(page).filter((el) => el.getAttribute('role') === 'switch');
  const texts = (page) => all(page).map((el) => el.textContent).filter(Boolean);
  const writes = (sent) => sent.filter((msg) => msg.type === 'lares/setup/parents');

  it('asks who is in control, and lists parents first, then the other users, never the children', async () => {
    const { page } = await mount();
    expect(page._back.heading.textContent).toBe('Parents');
    expect(page._box.children[0].tagName).toBe('H2');
    expect(page._box.children[0].textContent).toBe('Who is in control?');
    expect(STYLE).toMatch(/\.parents\s*{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
    expect(page._more.className).toBe('actions fit');
    expect(rows(page).map((row) => row.children[1].children[0].textContent)).toEqual(['Kim', 'Robin (You)', 'Sam']);
    expect(rows(page).map((row) => row.children[1].children[1].textContent)).toEqual([
      'may book, lock and set up',
      'may book, lock and set up',
      'sees nothing of the children',
    ]);
    expect(switches(page).map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false']);
    expect(rows(page).map((row) => row.className)).toEqual(['row setting', 'row setting', 'row setting pale']);
    const headings = all(page).filter((el) => el.tagName === 'H3');
    expect(headings.map((el) => el.textContent)).toEqual(['Other users']);
    expect(all(page).some((el) => el.textContent === 'Alex')).toBe(false);
    // By position in the list, from the fourth colour on (#113).
    expect(rows(page)[0].children[0].style.background).toBe(parentColor(0));
    expect(rows(page)[1].children[0].style.background).toBe(parentColor(1));
    expect(parentColor(0)).not.toBe(parentColor(1));
  });

  it('gives a parent the same colour here and in the overview, also with other users before (#116)', async () => {
    const users = [
      { id: 'id-abe', name: 'Abe', role: null, child: null, you: false },
      { id: 'id-kim', name: 'Kim', role: 'parent', child: null, you: false },
      { id: 'id-robin', name: 'Robin', role: 'parent', child: null, you: true },
    ];
    const { page } = await mount({ users });
    const here = rows(page).map((row) => [row.children[0].textContent, row.children[0].style.background]);
    const model = setupModel(VIEW, { data: OVERVIEW, failed: null }, en, 'en');
    const there = model.family.parents.letters.map((p) => [p.letter, p.color]);
    expect(here.slice(0, 2)).toEqual(there);
  });

  it('says it in German with du', async () => {
    const { page } = await mount({ texts: de, locale: 'de' });
    expect(page._back.heading.textContent).toBe('Eltern');
    expect(page._box.children[0].textContent).toBe('Wer hat die Kontrolle?');
    expect(texts(page)).toContain('Andere Benutzer');
    expect(texts(page)).toContain('darf buchen, sperren und einrichten');
    expect(texts(page)).toContain('sieht nichts von den Kindern');
    expect(texts(page)).toContain('Gut zu wissen');
  });

  it('has a box Good to know and, for administrators only, a button to add a user', async () => {
    const { page, setup, led } = await mount();
    expect(texts(page)).toContain('Good to know');
    expect(texts(page)).toContain(en.setup.goodToKnow);
    const add = all(page).find((el) => el.textContent === 'Add a user in Home Assistant');
    add.click();
    expect(led.at(-1)).toEqual({ text: 'Add a user in Home Assistant', path: '/config/users' });
    expect(setup).toBeDefined();
    const other = await mount({});
    other.setup._state = { data: { ...OVERVIEW, admin: false }, failed: null };
    other.setup._render();
    expect(all(other.page).some((el) => el.textContent === 'Add a user in Home Assistant')).toBe(false);
  });

  it('sends the whole new list at once, and says Saved', async () => {
    const { page, sent } = await mount();
    switches(page)[2].click();
    await settle();
    expect(writes(sent)).toEqual([{ type: 'lares/setup/parents', parents: ['id-kim', 'id-robin', 'id-sam'] }]);
    expect(page._answer.textContent).toBe('Saved');
    // The row stays where it is, now without the pale look.
    expect(rows(page).map((row) => row.className)).toEqual(['row setting', 'row setting', 'row setting']);
    expect(rows(page).map((row) => row.children[1].children[0].textContent)).toEqual(['Kim', 'Robin (You)', 'Sam']);
    switches(page)[0].click();
    await settle();
    expect(writes(sent).at(-1).parents).toEqual(['id-robin', 'id-sam']);
  });

  it('puts the switch back and says why when the server refuses', async () => {
    const refuse = () => Promise.reject({ error: { code: 'no_parent' } });
    const { page, sent } = await mount({ users: USERS.filter((u) => u.id !== 'id-kim'), answer: refuse });
    // Robin is the last parent.
    const ask = switches(page)[0];
    ask.click();
    // Robin is the user: asked first, nothing sent yet.
    expect(writes(sent)).toEqual([]);
    const remove = all(page).find((el) => el.textContent === 'Remove me');
    remove.click();
    await settle();
    expect(writes(sent)).toHaveLength(1);
    expect(switches(page)[0].getAttribute('aria-checked')).toBe('true');
    expect(page._answer.textContent).toBe('At least one parent has to stay.');
    expect(page._answer.className).toContain('problem');
  });

  it('says the reason in German', async () => {
    const refuse = () => Promise.reject({ error: { code: 'no_parent' } });
    const { page } = await mount({ texts: de, locale: 'de', answer: refuse });
    switches(page)[2].click();
    await settle();
    expect(page._answer.textContent).toBe('Ein Elternteil muss bleiben.');
    expect(switches(page)[2].getAttribute('aria-checked')).toBe('false');
  });

  it('asks before the own switch goes off, in place of the row, and Stay keeps the parent', async () => {
    const { page, sent } = await mount();
    switches(page)[1].click();
    expect(texts(page)).toContain(en.setup.askYourself);
    expect(rows(page).map((row) => row.children[1].children[0].textContent)).toEqual(['Kim', 'Sam']);
    expect(writes(sent)).toEqual([]);
    expect(globalThis.document.activeElement.textContent).toBe('Stay a parent');
    all(page).find((el) => el.textContent === 'Stay a parent').click();
    expect(texts(page)).not.toContain(en.setup.askYourself);
    expect(switches(page)[1].getAttribute('aria-checked')).toBe('true');
    expect(writes(sent)).toEqual([]);
  });

  it('removes oneself only after Remove me', async () => {
    const { page, sent } = await mount();
    switches(page)[1].click();
    all(page).find((el) => el.textContent === 'Remove me').click();
    await settle();
    expect(writes(sent)).toEqual([{ type: 'lares/setup/parents', parents: ['id-kim'] }]);
    expect(page._answer.textContent).toBe('Saved');
  });

  it('asks in German', async () => {
    const { page } = await mount({ texts: de, locale: 'de' });
    switches(page)[1].click();
    expect(texts(page)).toContain(de.setup.askYourself);
    expect(texts(page)).toContain('Elternteil bleiben');
    expect(texts(page)).toContain('Mich entfernen');
  });

  it('writes names as text and no user ID into the page', async () => {
    const users = [{ id: 'secret-id-1', name: '<b>Kim</b>', role: 'parent', child: null, you: false }];
    const { page, led } = await mount({ users });
    expect(texts(page)).toContain('<b>Kim</b>');
    expect(all(page).some((el) => el.tagName === 'B')).toBe(false);
    const seen = JSON.stringify({ texts: texts(page), led, data: all(page).map((el) => [el.dataset, el.attributes]) });
    expect(seen).not.toContain('secret-id-1');
  });

  it('shows the failure of the list with a way to try again', async () => {
    const { page } = await mount({ answer: null });
    const failing = new SetupView(new FakeElement('div'), () => Promise.reject({ error: { code: 'unauthorized' } }), {});
    failing.update(VIEW, en, 'en', true, ROUTE);
    await settle();
    expect(all(failing._parents).some((el) => el.textContent === en.errors.unauthorized)).toBe(true);
    expect(page).toBeDefined();
  });

  describe('without a parent (access setup)', () => {
    const NONE = USERS.map((user) => ({ ...user, role: user.role === 'child' ? 'child' : null }));

    it('switches only the own switch on, and saves nothing before the button', async () => {
      const { page, sent } = await mount({ users: NONE, view: SETUP_VIEW });
      // The own row comes first, with its switch on.
      expect(switches(page).map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
      expect(all(page).find((el) => el.textContent === 'Use Robin')).toBeDefined();
      switches(page)[2].click();
      expect(writes(sent)).toEqual([]);
      expect(all(page).find((el) => el.textContent === 'Use Robin and Sam')).toBeDefined();
      // The own switch goes off without a question: nothing is saved.
      switches(page)[0].click();
      expect(texts(page)).not.toContain(en.setup.askYourself);
      expect(writes(sent)).toEqual([]);
    });

    it('says when you are not among them, and saves the chosen with the button', async () => {
      const { page, sent } = await mount({ users: NONE, view: SETUP_VIEW });
      switches(page)[2].click();
      switches(page)[0].click();
      expect(texts(page)).toContain('You are not among them. After this only Sam can go on.');
      all(page).find((el) => el.textContent === 'Use Sam').click();
      await settle();
      expect(writes(sent)).toEqual([{ type: 'lares/setup/parents', parents: ['id-sam'] }]);
      expect(page._answer.textContent).toBe('Saved');
    });

    it('does not say so while you are among them, and speaks German', async () => {
      const { page } = await mount({ users: NONE, view: SETUP_VIEW, texts: de, locale: 'de' });
      expect(texts(page).some((t) => t.startsWith('Du bist nicht dabei'))).toBe(false);
      switches(page)[0].click();
      switches(page)[2].click();
      expect(texts(page)).toContain('Du bist nicht dabei. Danach kann nur Sam weitermachen.');
      expect(all(page).find((el) => el.textContent === 'Sam übernehmen')).toBeDefined();
    });

    it('shows the page with the settings button for the administrator', async () => {
      const { page } = await mount({ users: NONE, view: SETUP_VIEW });
      expect(all(page).some((el) => el.textContent === 'Add a user in Home Assistant')).toBe(true);
    });

    it('shows what the server says after the button: the view turns into a parent view', async () => {
      const { setup } = await mount({ users: NONE, view: SETUP_VIEW });
      const page = setup._parents;
      setup.update(VIEW, en, 'en', true, ROUTE);
      await settle();
      expect(setup._page).toBe('parents');
      expect(page._setupMode).toBe(false);
      expect(page._back.back.hidden).toBe(false);
    });
  });
});
