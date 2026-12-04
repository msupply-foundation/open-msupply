import { vi } from 'vitest';

/*
 * A minimal DOM for component tests (the suite has none): enough for Solid to
 * render, set attributes, attach listeners and dispatch events.
 *
 * Importing it installs it, so import it before the component under test.
 */

export type Child = FakeElement | FakeText | FakeComment;

class FakeNodeBase {
  parentNode: FakeElement | null = null;
  get nextSibling(): Child | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this as unknown as Child) + 1] ?? null;
  }
  // Solid removes a node this way when a <Show> closes over several nodes.
  remove() {
    this.parentNode?.removeChild(this as unknown as Child);
  }
}

export class FakeText extends FakeNodeBase {
  nodeType = 3;
  data: string;
  constructor(data: string) {
    super();
    this.data = data;
  }
  cloneNode() {
    return new FakeText(this.data);
  }
}

export class FakeComment extends FakeNodeBase {
  nodeType = 8;
  cloneNode() {
    return new FakeComment();
  }
}

/** A dispatched event: enough for handlers to read and prevent it. */
export interface FakeEvent {
  type: string;
  target: FakeElement;
  currentTarget: FakeElement;
  key?: string;
  /** A popover's `toggle` event: the state it moved to. */
  newState?: 'open' | 'closed';
  defaultPrevented: boolean;
  preventDefault: () => void;
  propagationStopped: boolean;
  stopPropagation: () => void;
}

// Every open popover, in any tree: what showing an `auto` one closes.
const openPopovers = new Set<FakeElement>();

class FakeStyle {
  [key: string]: unknown;
  props = new Map<string, string>();
  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }
  removeProperty(name: string) {
    this.props.delete(name);
  }
}

export class FakeElement extends FakeNodeBase {
  nodeType = 1;
  childNodes: Child[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, ((e: FakeEvent) => void)[]>();
  // Solid's delegated handlers (`$$click`) and plain properties land here.
  [key: string]: unknown;
  tagName: string;
  /**
   * Inline styles a component sets: assigned directly (a popover's measured
   * top/left) or property by property, as Solid sets a `style` object
   * (Spinner's size), which lands in `props`.
   */
  style = new FakeStyle();
  constructor(tagName: string) {
    super();
    this.tagName = tagName;
  }
  // Solid's spread reads it (a component spreading its rest, Dynamic, and a
  // custom element's name, which has a dash).
  get nodeName() {
    return this.tagName.toUpperCase();
  }
  get classList() {
    const names = () =>
      (this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    return {
      add: (...add: string[]) =>
        this.setAttribute(
          'class',
          [...new Set([...names(), ...add])].join(' ')
        ),
      remove: (...remove: string[]) =>
        this.setAttribute(
          'class',
          names()
            .filter(n => !remove.includes(n))
            .join(' ')
        ),
      contains: (name: string) => names().includes(name),
    };
  }
  contains(node: Child | null): boolean {
    if (!node) return false;
    if (node === (this as unknown as Child)) return true;
    return this.childNodes.some(
      c => c === node || (c instanceof FakeElement && c.contains(node))
    );
  }
  // The native Popover API, as far as a component drives it: open state, the
  // `toggle` event a closing popover fires (light dismiss, Escape), and the
  // platform's rule that showing an `auto` popover closes every open `auto`
  // popover that isn't its ancestor (a `manual` one closes nothing).
  popoverOpen = false;
  showPopover() {
    if (this.popoverOpen) return;
    if (this.getAttribute('popover') === 'auto')
      for (const open of [...openPopovers])
        if (open.getAttribute('popover') === 'auto' && !open.contains(this))
          open.hidePopover();
    this.popoverOpen = true;
    openPopovers.add(this);
  }
  hidePopover() {
    if (!this.popoverOpen) return;
    this.popoverOpen = false;
    openPopovers.delete(this);
    fire(this, 'toggle', { newState: 'closed' });
  }
  matches(selector: string) {
    return selector === ':popover-open' && this.popoverOpen;
  }
  // Geometry: a box, so placement code runs to the end.
  offsetHeight = 20;
  offsetWidth = 100;
  getBoundingClientRect() {
    return {
      top: 100,
      bottom: 120,
      left: 100,
      right: 200,
      width: 100,
      height: 20,
    };
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  set className(value: string) {
    this.setAttribute('class', value);
  }
  get textContent(): string {
    return this.childNodes
      .map(c =>
        c instanceof FakeElement
          ? c.textContent
          : c instanceof FakeText
            ? c.data
            : ''
      )
      .join('');
  }
  set textContent(value: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (value !== '') this.appendChild(new FakeText(String(value)));
  }
  appendChild(node: Child) {
    return this.insertBefore(node, null);
  }
  insertBefore(node: Child, before: Child | null) {
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    if (at < 0) this.childNodes.push(node);
    else this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  removeChild(node: Child) {
    this.childNodes = this.childNodes.filter(c => c !== node);
    node.parentNode = null;
    return node;
  }
  replaceChild(node: Child, old: Child) {
    this.insertBefore(node, old);
    return this.removeChild(old);
  }
  cloneNode(): FakeElement {
    const copy = new FakeElement(this.tagName);
    for (const [k, v] of this.attributes) copy.attributes.set(k, v);
    for (const c of this.childNodes) copy.appendChild(c.cloneNode());
    return copy;
  }
  // Events Solid attaches directly rather than delegating (blur, focus).
  addEventListener(type: string, fn: (e: FakeEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: (e: FakeEvent) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter(f => f !== fn)
    );
  }
  /** Focus moves here; whatever held it is blurred first. */
  focus() {
    if (fakeDocument.activeElement === this) return;
    fakeDocument.activeElement?.blur();
    fakeDocument.activeElement = this;
    fire(this, 'focus');
  }
  blur() {
    if (fakeDocument.activeElement !== this) return;
    fakeDocument.activeElement = null;
    fire(this, 'blur');
  }
  /** Every element under this one, this one first. */
  all(): FakeElement[] {
    return [
      this,
      ...this.childNodes.flatMap(c =>
        c instanceof FakeElement ? c.all() : []
      ),
    ];
  }
}

/**
 * Dispatch `type` on `el`: its delegated handler (`$$type`), else its
 * listeners. Returns the event, to check `defaultPrevented`.
 */
export const fire = (
  el: FakeElement,
  type: string,
  init: Partial<FakeEvent> = {}
): FakeEvent => {
  const event: FakeEvent = {
    type,
    target: el,
    currentTarget: el,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    propagationStopped: false,
    stopPropagation() {
      event.propagationStopped = true;
    },
    ...init,
  };
  const delegated = el[`$$${type}`];
  if (typeof delegated === 'function') delegated.call(el, event);
  for (const fn of el.listeners.get(type) ?? []) fn(event);
  return event;
};

/**
 * A click as a browser runs it: mousedown (blurs the focused element unless
 * prevented), then click. A disabled button ignores it.
 */
export const press = (button: FakeElement) => {
  if (button.disabled) return;
  const down = fire(button, 'mousedown');
  if (!down.defaultPrevented) fakeDocument.activeElement?.blur();
  fire(button, 'click');
};

// Elements that never hold children, so a template's `<input>` is a sibling
// of what follows it, not its parent.
const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'wbr']);

// Solid's templates: open tags (closing ones may be left off at the end),
// text, and `<!>` markers.
export const parse = (html: string): FakeElement => {
  const root = new FakeElement('#root');
  let at = root;
  for (const [, close, name, attrs, comment, text] of html.matchAll(
    /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|(<!>)|([^<]+)/g
  )) {
    if (comment) at.appendChild(new FakeComment());
    else if (text) at.appendChild(new FakeText(text));
    else if (close) at = at.parentNode ?? root;
    else {
      const el = new FakeElement(name);
      for (const [, k, v] of attrs.matchAll(
        /([^\s=]+)(?:=("[^"]*"|'[^']*'|[^\s"'>]+))?/g
      ))
        el.setAttribute(k, (v ?? '').replace(/^["']|["']$/g, ''));
      at.appendChild(el);
      if (!attrs.trim().endsWith('/') && !VOID.has(name.toLowerCase())) at = el;
    }
  }
  return root;
};

export const fakeDocument = {
  activeElement: null as FakeElement | null,
  // Where a <Portal> with no mount renders.
  body: new FakeElement('body'),
  // Solid's templates are <template>s; anything else (a portal's wrapper, or
  // an element Dynamic renders by name, such as a heading at its rank) is an
  // element.
  createElement: (tag: string) =>
    tag === 'template'
      ? {
          set innerHTML(html: string) {
            this.content = { firstChild: parse(html).firstChild };
          },
          content: undefined as unknown,
        }
      : new FakeElement(tag),
  createTextNode: (data: string) => new FakeText(data),
  // Document listeners (Solid's delegation, a component's outside-press and
  // Escape handlers): kept, and run only by fireOnDocument.
  listeners: new Map<string, ((e: FakeEvent) => void)[]>(),
  addEventListener(type: string, fn: (e: FakeEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  },
  removeEventListener(type: string, fn: (e: FakeEvent) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter(f => f !== fn)
    );
  },
};

/**
 * Dispatch `type` to the document's listeners, as an event from `target`
 * reaching the document. Returns the event, to check `defaultPrevented`.
 */
export const fireOnDocument = (
  type: string,
  target: FakeElement,
  init: Partial<FakeEvent> = {}
): FakeEvent => {
  const event: FakeEvent = {
    type,
    target,
    currentTarget: target,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    propagationStopped: false,
    stopPropagation() {
      event.propagationStopped = true;
    },
    ...init,
  };
  for (const fn of fakeDocument.listeners.get(type) ?? []) fn(event);
  return event;
};

vi.stubGlobal('document', fakeDocument);
vi.stubGlobal('window', {
  document: fakeDocument,
  innerWidth: 1024,
  innerHeight: 768,
  addEventListener: () => {},
  removeEventListener: () => {},
});
// A <Portal> checks its mount against it (a <head> mount is special-cased).
vi.stubGlobal('HTMLHeadElement', class {});
vi.stubGlobal('getComputedStyle', () => ({ direction: 'ltr' }));
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('cancelAnimationFrame', () => {});
