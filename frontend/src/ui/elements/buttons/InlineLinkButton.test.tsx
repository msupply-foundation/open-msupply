import { createRoot } from 'solid-js';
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

const mount = (tone?: 'text' | 'action') => {
  const onClick = vi.fn();
  const span = resolve(
    createRoot(d => {
      dispose = d;
      return (
        <InlineLinkButton onClick={onClick} tone={tone} testId="gap-link">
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
});
