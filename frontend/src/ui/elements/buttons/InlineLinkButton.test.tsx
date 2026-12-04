import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * InlineLinkButton is a `<span role="button">`, not a native `<button>`, so it
 * wraps with its sentence; what the native element gave for free is its own
 * code: in the tab order, Enter pressing it on keydown, Space on keyup without
 * scrolling the page. The suite runs without a DOM (vitest.workspace.ts), so
 * the span renders into a small stand-in document (as PickerField.test.tsx
 * does): enough for Solid to build the template, set attributes, insert the
 * words and hold the delegated handlers, which the test calls as Solid's
 * listener would.
 */

type Child = FakeElement | FakeText | FakeComment;

class FakeNodeBase {
  parentNode: FakeElement | null = null;
  get nextSibling(): Child | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this as unknown as Child) + 1] ?? null;
  }
}
class FakeText extends FakeNodeBase {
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
class FakeComment extends FakeNodeBase {
  nodeType = 8;
  cloneNode() {
    return new FakeComment();
  }
}
class FakeElement extends FakeNodeBase {
  nodeType = 1;
  childNodes: Child[] = [];
  attributes = new Map<string, string>();
  // Inline styles Solid sets property by property (Spinner's size).
  style = {
    props: new Map<string, string>(),
    setProperty(name: string, value: string) {
      this.props.set(name, value);
    },
    removeProperty(name: string) {
      this.props.delete(name);
    },
  };
  // Solid's delegated handlers (`$$keydown`) and plain properties land here.
  [key: string]: unknown;
  tagName: string;
  constructor(tagName: string) {
    super();
    this.tagName = tagName;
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
}

// Solid's templates: open tags, attributes, text and `<!>` markers.
const parse = (html: string): FakeElement => {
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
      if (!attrs.trim().endsWith('/')) at = el;
    }
  }
  return root;
};

// In place before the component loads: its module registers Solid's
// delegated listeners on the document as it is imported.
vi.hoisted(() => {
  const fakeDocument = {
    createElement: () => ({
      set innerHTML(html: string) {
        this.content = { firstChild: parse(html).firstChild };
      },
      content: undefined as unknown,
    }),
    createTextNode: (data: string) => new FakeText(data),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', { document: fakeDocument });
});

// The router's link, as a plain <a> with the props the component passes it:
// enough to tell which element it drew and with what, without a router.
vi.mock('@solidjs/router', () => ({
  A: (p: {
    href: string;
    class: string;
    'data-tone': string;
    'data-testid'?: string;
    ref: (el: HTMLElement) => void;
    onClick: () => void;
    children: unknown;
  }) => (
    <a
      ref={p.ref}
      href={p.href}
      class={p.class}
      data-tone={p['data-tone']}
      data-testid={p['data-testid']}
      onClick={() => p.onClick()}
    >
      {p.children as string}
    </a>
  ),
}));

import { InlineLinkButton } from './InlineLinkButton';

let dispose: (() => void) | undefined;
// The component returns its <Show>'s accessor: read it for the element.
const resolve = (rendered: unknown): unknown =>
  typeof rendered === 'function' ? (rendered as () => unknown)() : rendered;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const mount = (
  tone?: 'text' | 'action',
  busy?: () => boolean,
  live?: 'polite'
) => {
  const onClick = vi.fn();
  const span = resolve(
    createRoot(d => {
      dispose = d;
      return (
        <InlineLinkButton
          onClick={onClick}
          tone={tone}
          busy={busy?.()}
          aria-live={live}
          testId="gap-link"
        >
          Incoterm
        </InlineLinkButton>
      );
    })
  ) as unknown as FakeElement;
  // What Solid's delegated listener does for a key on the span: call its
  // handler with the event.
  const key = (type: 'keydown' | 'keyup', key: string) => {
    const event = {
      key,
      currentTarget: span,
      target: span,
      preventDefault: vi.fn(),
    };
    (span[`$$${type}`] as (e: unknown) => void)(event);
    return event;
  };
  return { span, onClick, key };
};

describe('InlineLinkButton', () => {
  it('is a span in the tab order that reads as a button', () => {
    const { span } = mount();
    expect(span.tagName).toBe('span');
    expect(span.getAttribute('role')).toBe('button');
    expect(span.getAttribute('tabindex')).toBe('0');
    expect(span.getAttribute('data-testid')).toBe('gap-link');
    expect(span.textContent).toBe('Incoterm');
  });

  it('hands its span to a ref, so a focus target can bind to it', () => {
    let bound: unknown;
    const span = resolve(
      createRoot(d => {
        dispose = d;
        return (
          <InlineLinkButton onClick={() => {}} ref={el => (bound = el)}>
            Incoterm
          </InlineLinkButton>
        );
      })
    );
    expect(bound).toBe(span);
  });

  it('takes the text colour by default, and the action blue as an action', () => {
    expect(mount().span.getAttribute('data-tone')).toBe('text');
    dispose?.();
    expect(mount('action').span.getAttribute('data-tone')).toBe('action');
  });

  it('is pressed by Enter on keydown', () => {
    const { onClick, key } = mount();
    const down = key('keydown', 'Enter');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(down.preventDefault).toHaveBeenCalled();
    key('keyup', 'Enter');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is pressed by Space on keyup, and Space doesn't scroll the page", () => {
    const { onClick, key } = mount();
    const down = key('keydown', ' ');
    // Not yet: a button presses on Space's release.
    expect(onClick).not.toHaveBeenCalled();
    // The page doesn't scroll: Space's default is prevented on keydown.
    expect(down.preventDefault).toHaveBeenCalled();
    const up = key('keyup', ' ');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(up.preventDefault).toHaveBeenCalled();
  });

  it('ignores other keys', () => {
    const { onClick, key } = mount();
    const down = key('keydown', 'a');
    key('keyup', 'a');
    expect(onClick).not.toHaveBeenCalled();
    expect(down.preventDefault).not.toHaveBeenCalled();
  });

  it('is a polite live region when asked, so a label swap is read out', () => {
    expect(mount().span.getAttribute('aria-live')).toBeNull();
    dispose?.();
    expect(
      mount('action', undefined, 'polite').span.getAttribute('aria-live')
    ).toBe('polite');
  });

  it('is pressed by a click', () => {
    const { span, onClick } = mount();
    (span.$$click as (e: unknown) => void)({
      currentTarget: span,
      target: span,
    });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is a link, with the same look and test id, when it goes somewhere', () => {
    const onClick = vi.fn();
    let bound: unknown;
    const link = resolve(
      createRoot(d => {
        dispose = d;
        return (
          <InlineLinkButton
            href="/tender?tab=plan"
            onClick={onClick}
            testId="gap-link"
            ref={el => (bound = el)}
          >
            Plan: Incoterm not filled in
          </InlineLinkButton>
        );
      })
    ) as unknown as FakeElement;
    expect(link.tagName).toBe('a');
    expect(link.getAttribute('href')).toBe('/tender?tab=plan');
    expect(link.getAttribute('role')).toBeNull();
    expect(link.getAttribute('data-tone')).toBe('text');
    expect(link.getAttribute('data-testid')).toBe('gap-link');
    expect(bound).toBe(link);
    (link.$$click as (e: unknown) => void)({
      currentTarget: link,
      target: link,
    });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  describe('busy, while what it started is still running', () => {
    const descendants = (el: FakeElement): FakeElement[] =>
      el.childNodes.flatMap(c =>
        c instanceof FakeElement ? [c, ...descendants(c)] : []
      );
    // The ring: the library's Spinner, decorative.
    const ring = (span: FakeElement) =>
      descendants(span).find(c => c.getAttribute('aria-hidden') === 'true');
    const click = (span: FakeElement) =>
      (span.$$click as (e: unknown) => void)({
        currentTarget: span,
        target: span,
      });

    it('says so to assistive technology, and draws a ring before its words', () => {
      const { span } = mount('action', () => true);
      expect(span.getAttribute('aria-busy')).toBe('true');
      expect(span.getAttribute('aria-disabled')).toBe('true');
      expect(ring(span)).toBeDefined();
      const ringHolder = span.childNodes.find(
        c => c instanceof FakeElement && descendants(c).includes(ring(span)!)
      )!;
      expect(span.childNodes.indexOf(ringHolder)).toBeLessThan(
        span.childNodes.findIndex(
          c => c instanceof FakeText && c.data === 'Incoterm'
        )
      );
    });

    it("draws the ring at the text's size, without announcing it a second time", () => {
      const { span } = mount('action', () => true);
      const spinner = ring(span)!;
      // Decorative: aria-busy on the link already says it is working.
      expect(spinner.getAttribute('role')).toBeNull();
      expect(spinner.getAttribute('aria-label')).toBeNull();
      // Sized in em, so it follows the sentence's text.
      expect(spinner.style.props.get('font-size')).toBe('0.85em');
    });

    it('ignores a click, Enter and Space until it ends, keeping its place in the tab order', () => {
      const { span, onClick, key } = mount('action', () => true);
      click(span);
      const enter = key('keydown', 'Enter');
      const spaceDown = key('keydown', ' ');
      const spaceUp = key('keyup', ' ');
      // The press is ignored, not just marked as disabled.
      expect(onClick).not.toHaveBeenCalled();
      // The keys are still taken, so Space doesn't scroll the page away.
      expect(enter.preventDefault).toHaveBeenCalled();
      expect(spaceDown.preventDefault).toHaveBeenCalled();
      expect(spaceUp.preventDefault).toHaveBeenCalled();
      // Still focusable and not natively disabled, so focus stays on it.
      expect(span.getAttribute('tabindex')).toBe('0');
      expect(span.getAttribute('disabled')).toBeNull();
    });

    it('is pressed again once it ends', () => {
      const [busy, setBusy] = createSignal(true);
      // An accessor handed on as one: the JSX inside mount reads it.
      // eslint-disable-next-line solid/reactivity
      const { span, onClick, key } = mount('action', busy);
      click(span);
      expect(onClick).not.toHaveBeenCalled();
      setBusy(false);
      expect(span.getAttribute('aria-busy')).toBeNull();
      expect(ring(span)).toBeUndefined();
      click(span);
      key('keydown', 'Enter');
      key('keyup', ' ');
      expect(onClick).toHaveBeenCalledTimes(3);
    });

    it('has no busy state or ring otherwise', () => {
      const { span } = mount('action');
      expect(span.getAttribute('aria-busy')).toBeNull();
      expect(span.getAttribute('aria-disabled')).toBeNull();
      expect(ring(span)).toBeUndefined();
    });
  });
});
