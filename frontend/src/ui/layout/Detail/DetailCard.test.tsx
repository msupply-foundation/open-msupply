import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The numbered step card (the tender's Review and confirm window): DetailCard's
 * `step`, `header="band"` and `headingLevel`, and LabelledValue's
 * `layout="spread"` for its counts. The suite runs without a DOM
 * (vitest.workspace.ts), so the components render into a small stand-in
 * document, as InlineLinkButton.test.tsx does.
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
  // Read by Solid's spread (Dynamic, and a component spreading its rest).
  get nodeName() {
    return this.tagName.toUpperCase();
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
    // Solid's templates come through a <template>; Dynamic's element (the
    // card's heading at its rank) is created by name.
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
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', { document: fakeDocument });
});

import { DetailCard } from './DetailCard';
import { LabelledValue } from '../../elements/typography/LabelledValue';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const render = (build: () => unknown): FakeElement =>
  createRoot(d => {
    dispose = d;
    return build();
  }) as FakeElement;

const all = (root: FakeElement, test: (el: FakeElement) => boolean) => {
  const found: FakeElement[] = [];
  const walk = (el: FakeElement) => {
    for (const child of el.childNodes)
      if (child instanceof FakeElement) {
        if (test(child)) found.push(child);
        walk(child);
      }
  };
  walk(root);
  return found;
};

describe('DetailCard as a numbered step', () => {
  const card = (props: Partial<Parameters<typeof DetailCard>[0]> = {}) =>
    render(() => (
      <DetailCard title="Plan" {...props}>
        body
      </DetailCard>
    ));

  it('shows the step’s number in a ring before the title, hidden from screen readers', () => {
    const root = card({ step: 1 });
    const [ring] = all(
      root,
      el => el.textContent === '1' && el.tagName === 'span'
    );
    expect(ring?.getAttribute('aria-hidden')).toBe('true');
    // The ring comes before the title in the same line.
    const line = ring!.parentNode!;
    const title = line.childNodes.find(
      c => c instanceof FakeElement && c.textContent === 'Plan'
    ) as FakeElement;
    expect(line.childNodes.indexOf(ring!)).toBeLessThan(
      line.childNodes.indexOf(title)
    );
  });

  it('has no ring without a step', () => {
    const root = card();
    expect(
      all(root, el => el.getAttribute('aria-hidden') === 'true')
    ).toHaveLength(0);
  });

  it('heads the card at the rank asked for, h2 by default', () => {
    expect(all(card(), el => el.tagName === 'h2')[0]?.textContent).toBe('Plan');
    dispose?.();
    const inDialog = card({ headingLevel: 3 });
    expect(all(inDialog, el => el.tagName === 'h3')[0]?.textContent).toBe(
      'Plan'
    );
    expect(all(inDialog, el => el.tagName === 'h2')).toHaveLength(0);
  });

  it('keeps a hidden title at the same rank', () => {
    const root = card({ titleHidden: true, headingLevel: 3 });
    expect(all(root, el => el.tagName === 'h3')).toHaveLength(1);
  });

  it('puts its attention note after the title on the same line, outside the heading', () => {
    const root = card({ step: 1, attention: '· 1 to fix' });
    const [heading] = all(root, el => el.tagName === 'h2');
    expect(heading?.textContent).toBe('Plan');
    const [note] = all(
      root,
      el => el.tagName === 'span' && el.textContent === '· 1 to fix'
    );
    expect(note).toBeDefined();
    const line = heading!.parentNode!;
    expect(note!.parentNode).toBe(line);
    expect(line.childNodes.indexOf(heading!)).toBeLessThan(
      line.childNodes.indexOf(note!)
    );
  });

  it('has no attention note unless given one', () => {
    expect(all(card(), el => el.textContent === '· 1 to fix')).toHaveLength(0);
  });

  it('draws the header as a band only when asked', () => {
    expect(card().getAttribute('data-header')).toBe('plain');
    dispose?.();
    expect(card({ header: 'band' }).getAttribute('data-header')).toBe('band');
  });
});

describe('DetailCard title badge', () => {
  const card = (props: Partial<Parameters<typeof DetailCard>[0]> = {}) =>
    render(() => (
      <DetailCard
        title="Documents for suppliers"
        titleBadge={<span data-testid="badge">Suppliers see these</span>}
        {...props}
      >
        body
      </DetailCard>
    ));
  const badgeIn = (root: FakeElement) =>
    all(root, el => el.getAttribute('data-testid') === 'badge');

  it('shows the badge straight after the title, on the title’s line', () => {
    const root = card();
    const [badge] = badgeIn(root);
    const [title] = all(root, el => el.tagName === 'h2');
    expect(badge?.textContent).toBe('Suppliers see these');
    const line = badge!.parentNode!;
    expect(title!.parentNode).toBe(line);
    // Next element after the title is the badge.
    const elements = line.childNodes.filter(c => c instanceof FakeElement);
    expect(elements.indexOf(badge!)).toBe(elements.indexOf(title!) + 1);
  });

  it('marks the title’s line data-badged, so it can wrap the badge under the title', () => {
    const [badge] = badgeIn(card());
    expect(badge!.parentNode!.getAttribute('data-badged')).toBe('');
  });

  it('leaves the title’s line unmarked without a badge', () => {
    // Rendered without the prop: mergeProps keeps the earlier value over an
    // explicit undefined.
    const root = render(() => (
      <DetailCard title="Documents for suppliers">body</DetailCard>
    ));
    const [title] = all(root, el => el.tagName === 'h2');
    expect(title!.parentNode!.getAttribute('data-badged')).toBeNull();
  });

  it('shows no badge when the title is hidden', () => {
    const root = card({ titleHidden: true });
    expect(badgeIn(root)).toHaveLength(0);
    expect(
      all(root, el => el.getAttribute('data-badged') !== null)
    ).toHaveLength(0);
    // The hidden title is still there for screen readers.
    expect(all(root, el => el.tagName === 'h2')[0]?.textContent).toBe(
      'Documents for suppliers'
    );
  });
});

describe('DetailCard icon', () => {
  // An icon component that counts how often it is built: a lazy JSX prop read
  // twice (the <Show> test and the insertion) would build it twice
  // (kdd/solid-reactivity-pitfalls §3).
  const counting = () => {
    let built = 0;
    const Icon = () => {
      built += 1;
      return <svg data-icon="" />;
    };
    return { Icon, built: () => built };
  };
  const icons = (root: FakeElement) =>
    all(root, el => el.getAttribute('data-icon') === '');

  it('renders the icon once, hidden from screen readers, before the heading', () => {
    const { Icon, built } = counting();
    const root = render(() => (
      <DetailCard title="From a spreadsheet" icon={<Icon />}>
        body
      </DetailCard>
    ));
    expect(icons(root)).toHaveLength(1);
    expect(built()).toBe(1);
    const holder = icons(root)[0]!.parentNode!;
    expect(holder.getAttribute('aria-hidden')).toBe('true');
    // The holder and the heading share the title line, the icon first.
    const line = holder.parentNode!;
    const heading = all(line, el => el.tagName === 'h2')[0]!;
    expect(heading.textContent).toBe('From a spreadsheet');
    expect(line.childNodes.indexOf(holder)).toBeLessThan(
      line.childNodes.indexOf(heading)
    );
  });

  it('shows no icon when the title is hidden', () => {
    const { Icon, built } = counting();
    const root = render(() => (
      <DetailCard title="From a spreadsheet" titleHidden icon={<Icon />}>
        body
      </DetailCard>
    ));
    expect(icons(root)).toHaveLength(0);
    expect(built()).toBe(0);
    // The heading stays for screen readers.
    expect(all(root, el => el.tagName === 'h2')).toHaveLength(1);
  });

  it('shows no icon without a title', () => {
    const { Icon, built } = counting();
    const root = render(() => <DetailCard icon={<Icon />}>body</DetailCard>);
    expect(icons(root)).toHaveLength(0);
    expect(built()).toBe(0);
  });
});

describe('LabelledValue spread', () => {
  it('lays the label and value out at either end of one line', () => {
    const root = render(() => (
      <LabelledValue layout="spread" label="With supply conditions">
        2 of 3
      </LabelledValue>
    ));
    expect(root.getAttribute('data-layout')).toBe('spread');
    expect(root.textContent).toBe('With supply conditions2 of 3');
  });

  it('stacks by default', () => {
    const root = render(() => (
      <LabelledValue label="Incoterm">CIP</LabelledValue>
    ));
    expect(root.getAttribute('data-layout')).toBe('stacked');
  });
});
