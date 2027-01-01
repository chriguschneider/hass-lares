// Shared by the tests of the page; not a test file itself.

// A DOM just big enough for the views of the page: elements, children, attributes, clicks.
export class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.parent = null;
    this.className = '';
    this.style = { setProperty: (key, value) => (this.style[key] = value) };
  }
  get parentNode() {
    return this.parent;
  }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }
  insertBefore(node, ref) {
    node.remove();
    node.parent = this;
    const index = ref ? this.children.indexOf(ref) : -1;
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }
  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  removeAttribute(key) {
    delete this.attributes[key];
  }
  getAttribute(key) {
    return this.attributes[key] ?? null;
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  click() {
    if (!this.disabled) for (const listener of this.listeners.click ?? []) listener();
  }
  focus() {
    globalThis.document.activeElement = this;
  }
  scrollIntoView(options) {
    (globalThis.document.scrolledTo ??= []).push({ el: this, options });
  }
  *visible() {
    if (this.hidden) return;
    yield this;
    for (const child of this.children) yield* child.visible();
  }
}

// What is seen of an element: visible, and not hidden from screen readers
// either, like the words a button keeps for while it runs (style.js).
export function* shown(el) {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return;
  yield el;
  for (const child of el.children) yield* shown(child);
}

/** What a button says: the text of what is shown of it. */
export const wordsOf = (el) => [...shown(el)].map((c) => c.textContent).join('');

// The classList of the page's host element, which is no FakeElement.
export function fakeClassList() {
  const names = new Set();
  return {
    add: (name) => names.add(name),
    toggle: (name, on) => (on ? names.add(name) : names.delete(name), on),
    contains: (name) => names.has(name),
    [Symbol.iterator]: () => names.values(),
  };
}

export function fakeDocument() {
  return {
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag),
  };
}
