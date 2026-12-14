import {
  children,
  createRoot,
  createSignal,
  onCleanup,
  type JSX,
} from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The patient search (spec/patients S2 step ①; cases OMS-REG-DIS-01 `.55`–
 * `.58`, `.61`, `.69`, `.70`, `.73`, `.74`, and OMS-REG-DIS-03 `.84`). The
 * dialog's own logic runs for real — the debounce (on fake timers), the
 * token checks, when other facilities are asked and what New patient hands
 * on. The library components are stand-ins that keep
 * the props they were given, so the test reads the fields, tables, buttons
 * and warnings as rendered and acts through their callbacks. The searches
 * are mocked, each answering when the test says so.
 *
 * The suite runs without a DOM (vitest.workspace.ts); the dialog's two plain
 * elements (the local table's wrapper and the warning's text) are made by a
 * stand-in `document` that just keeps their text.
 */

// ---- a stand-in document, for the dialog's own <div> and <span>s ----

class FakeNode {
  firstChild: { data: string } | null = null;
  nextSibling = null;
  get textContent() {
    return this.firstChild?.data ?? '';
  }
  set textContent(value: string) {
    this.firstChild = value === '' ? null : { data: String(value) };
  }
  cloneNode() {
    const node = new FakeNode();
    nodes.add(node);
    return node;
  }
  scrollIntoView() {}
}
const nodes = new Set<FakeNode>();
const texts = () => [...nodes].map(n => n.textContent);

// ---- the library stand-ins ----

type Props = Record<string, unknown>;
type Recorded = { props: Props; resolved: Record<string, () => unknown> };

/** Each stand-in rendered now, removed when its owner is cleaned up. */
const rendered = {
  buttons: new Set<Props>(),
  fields: new Set<Props>(),
  tables: new Set<Recorded>(),
  stacks: new Set<Props>(),
  alerts: new Set<Props>(),
  tooltips: new Set<Props>(),
};

// Resolve a JSX prop as the real component would insert it, once, reactively.
const resolve = (p: Props, keys: string[]) =>
  Object.fromEntries(
    keys.map(k => [k, children(() => p[k] as JSX.Element) as () => unknown])
  );

const keep = <T,>(set: Set<T>, value: T) => {
  set.add(value);
  onCleanup(() => set.delete(value));
};

vi.mock('../../ui/elements/feedback/Dialog', () => ({
  Dialog: (p: Props) => {
    dialogProps = p;
    const r = resolve(p, [
      'children',
      'headerActions',
      'actionsLead',
      'actions',
    ]);
    return () => Object.values(r).map(f => f());
  },
}));
vi.mock('../../ui/elements/feedback/Alert', () => ({
  Alert: (p: Props) => {
    keep(rendered.alerts, p);
    return resolve(p, ['children']).children;
  },
}));
vi.mock('../../ui/elements/feedback/InfoTooltip', () => ({
  InfoTooltip: (p: Props) => {
    keep(rendered.tooltips, p);
    return 'tooltip';
  },
}));
vi.mock('../../ui/elements/buttons/Button', () => ({
  Button: (p: Props) => {
    keep(rendered.buttons, p);
    return 'button';
  },
}));
vi.mock('../../ui/elements/buttons/StandardButtons', () => ({
  CancelButton: (p: Props) => {
    keep(rendered.buttons, p);
    return 'cancel';
  },
}));
vi.mock('../../ui/elements/inputs/TextField', () => ({
  TextField: (p: Props) => {
    keep(rendered.fields, p);
    return 'field';
  },
}));
vi.mock('../../ui/elements/table/DataTable', () => ({
  DataTable: (p: Props) => {
    keep(rendered.tables, {
      props: p,
      resolved: resolve(p, ['filters', 'empty']),
    });
    return null;
  },
}));
const passThrough = (p: Props) => resolve(p, ['children']).children;
vi.mock('../../ui/layout/Stack/Stack', () => ({
  Stack: (p: Props) => {
    keep(rendered.stacks, p);
    return passThrough(p);
  },
}));
vi.mock('../../ui/layout/Stack/HStack', () => ({
  HStack: (p: Props) => passThrough(p),
}));
vi.mock('../../ui/layout/Form/FormRow', () => ({
  FormRow: (p: Props) => passThrough(p),
}));
vi.mock('../../ui/elements/typography/Text', () => ({
  Text: (p: Props) => passThrough(p),
}));
vi.mock('../../ui/elements/feedback/EmptyState', () => ({
  EmptyState: () => 'empty',
}));
vi.mock('../../ui/elements/feedback/Spinner', () => ({
  Spinner: () => 'spinner',
}));
vi.mock('../../ui/icons', () => ({
  PlusCircleIcon: () => 'icon',
  RefreshIcon: () => 'icon',
  SearchIcon: () => 'icon',
}));
vi.mock('../../ui/utils/createFocusTarget', () => ({
  createFocusTarget: () => ({ ref: () => {} }),
}));
vi.mock('../../ui/utils/createMediaQuery', () => ({
  smoothScrollOptions: (o: unknown) => o,
}));
vi.mock('./patientFindColumns', () => ({ patientFindColumns: () => [] }));
vi.mock('../../intl', () => ({
  t: (key: string) => key,
  localeDateFormat: () => 'dd/MM/yyyy',
}));

// The props the dialog stand-in was last given (dismissable, …).
let dialogProps: Props = {};

let central = false;
vi.mock('../../api/serverInfo', () => ({ isCentralServer: () => central }));

// Whether the user can read dispensing records (recent patients need it).
let canReadDispensing = true;
// Whether they can create patients: a signal, as the real permission (read
// from the store context) is.
const [canMutatePatients, setCanMutatePatients] = createSignal(true);
vi.mock('../../store/storeContext', () => ({
  hasPermission: (permission: string) =>
    permission === 'PRESCRIPTION_QUERY'
      ? canReadDispensing
      : permission === 'PATIENT_MUTATE'
        ? canMutatePatients()
        : true,
}));

const linkPatientToStore = vi.fn();
vi.mock('./patientResource', () => ({
  linkPatientToStore: (...args: unknown[]) => linkPatientToStore(...args),
}));

const findPatients = vi.fn();
const findOtherFacilityPatients = vi.fn();
// Searches of other facilities that asked central: in the minute's pause
// after it was out of reach, only this site's own are asked for.
const centralAsks = () =>
  findOtherFacilityPatients.mock.calls.filter(
    call => (call[2] as { skipCentral?: boolean })?.skipCentral !== true
  ).length;
const recentPatients = vi.fn();
vi.mock('./patientFind', async importOriginal => ({
  ...(await importOriginal<typeof import('./patientFind')>()),
  findPatients: (...args: unknown[]) => findPatients(...args),
  findOtherFacilityPatients: (...args: unknown[]) =>
    findOtherFacilityPatients(...args),
  recentPatients: (...args: unknown[]) => recentPatients(...args),
}));

import {
  PatientSearchDialog,
  type PatientSearchDialogProps,
} from './PatientSearchDialog';
import { SEARCH_DEBOUNCE_MS } from '../../ui/utils/serverSearch';
import { countWrite } from '../../writeCount';
import type {
  CentralFind,
  FindResult,
  FindTerms,
  OtherFacilityOptions,
  PatientFindRow,
} from './patientFind';

let dispose: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', {
    createElement: () => ({
      innerHTML: '',
      content: { firstChild: new FakeNode() },
    }),
  });
  recentPatients.mockResolvedValue([]);
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  central = false;
  setCanMutatePatients(true);
  nodes.clear();
  findPatients.mockReset();
  findOtherFacilityPatients.mockReset();
  recentPatients.mockReset();
  linkPatientToStore.mockReset();
});

// ---- rows and replies ----

const row = (
  id: string,
  more: Partial<PatientFindRow> = {}
): PatientFindRow => ({
  id,
  code: id.toUpperCase(),
  code2: null,
  name: `Smith, ${id}`,
  firstName: id,
  lastName: 'Smith',
  gender: null,
  dateOfBirth: null,
  isDeceased: false,
  address1: null,
  ...more,
});
const here = (rows: PatientFindRow[]): FindResult => ({ rows, more: false });
const ok = (rows: PatientFindRow[]): CentralFind => ({
  kind: 'ok',
  rows,
  more: false,
});
const deferred = <T,>() => {
  let resolveIt!: (value: T) => void;
  const promise = new Promise<T>(r => (resolveIt = r));
  return { promise, resolve: resolveIt };
};

// ---- driving the dialog ----

const mount = (
  props: Partial<PatientSearchDialogProps> = {},
  options: { canCreate?: boolean } = {}
) => {
  const onChoose = vi.fn<PatientSearchDialogProps['onChoose']>();
  const onCreatePatient =
    vi.fn<NonNullable<PatientSearchDialogProps['onCreatePatient']>>();
  const [open, setOpen] = createSignal(true);
  createRoot(d => {
    dispose = d;
    return (
      <PatientSearchDialog
        open={open()}
        storeId="store"
        title="Find patient"
        onClose={() => {}}
        onChoose={onChoose}
        onCreatePatient={
          options.canCreate === false ? undefined : onCreatePatient
        }
        {...props}
      />
    );
  });
  return { onChoose, onCreatePatient, setOpen };
};

const TESTIDS = {
  firstName: 'patient-search-first-name',
  lastName: 'patient-search-last-name',
  dateOfBirth: 'patient-search-date-of-birth',
  id: 'patient-search-code',
} as const;
type Field = keyof typeof TESTIDS;

const field = (name: Field) => {
  const found = [...rendered.fields].find(
    p => p['data-testid'] === TESTIDS[name]
  );
  if (!found) throw new Error(`no ${name} field`);
  return found as {
    onInput: (e: { currentTarget: { value: string } }) => void;
    onKeyDown: (e: { key: string; preventDefault: () => void }) => void;
  };
};
const type = (name: Field, value: string) =>
  field(name).onInput({ currentTarget: { value } });
const pressEnter = (name: Field = 'lastName') =>
  field(name).onKeyDown({ key: 'Enter', preventDefault: () => {} });

/** Let the replies already settled run their continuations. */
const settle = () => vi.advanceTimersByTimeAsync(0);
/** Wait out the typing pause, and let the search's replies land. */
const pause = () => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);

const textOf = (value: unknown): unknown =>
  typeof value === 'function' ? textOf((value as () => unknown)()) : value;
const button = (testId: string) =>
  [...rendered.buttons].find(p => p['data-testid'] === testId) as
    { onClick: () => void; disabled?: boolean } | undefined;
const buttonLabelled = (label: string) =>
  [...rendered.buttons].find(p => textOf(p.children) === label) as
    { onClick: () => void } | undefined;

const tables = () => [...rendered.tables];
const localTable = () => tables().find(t => 'empty' in t.props);
const centralTable = () =>
  tables().find(t => 'pagination' in t.props && !('empty' in t.props));
const recentTable = () => tables().find(t => !('pagination' in t.props));
const localRows = () =>
  (localTable()?.props.rows as PatientFindRow[] | undefined)?.map(r => r.id);
const centralRows = () =>
  (centralTable()?.props.rows as PatientFindRow[] | undefined)?.map(r => r.id);
const centralLoading = () => centralTable()?.props.loading === true;
const otherFacilitiesShown = () =>
  [...rendered.stacks].some(
    p => p['data-testid'] === 'other-facilities-results'
  );
const centralWarning = () =>
  [...rendered.alerts].some(p => p.testId === 'central-search-error');

// ---- the tests ----

describe('OMS-REG-DIS-01.56 — the search runs once typing pauses, or on Enter', () => {
  it('lists nothing and asks nothing until a field is filled in', async () => {
    mount();
    await pause();
    expect(findPatients).not.toHaveBeenCalled();
    expect(localTable()).toBeUndefined();
  });

  it('searches once, 500ms after the last keystroke', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('lastName', 'Sm');
    await vi.advanceTimersByTimeAsync(400);
    type('lastName', 'Smi');
    await vi.advanceTimersByTimeAsync(499);
    expect(findPatients).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(findPatients).toHaveBeenCalledOnce();
    expect(findPatients.mock.calls[0].slice(0, 3)).toEqual([
      'store',
      { lastName: 'Smi', firstName: '', dob: undefined, id: '' },
      0,
    ]);
    await settle();
    expect(localRows()).toEqual(['a']);
  });

  it('searches straight away on Enter, and not again when the pause would end', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('lastName', 'Smith');
    pressEnter();
    expect(findPatients).toHaveBeenCalledOnce();
    await pause();
    expect(findPatients).toHaveBeenCalledOnce();
  });

  it('searches a year typed as a date of birth as the whole year (.55)', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('dateOfBirth', '1984');
    await pause();
    expect((findPatients.mock.calls[0][1] as FindTerms).dob).toEqual({
      from: '1984-01-01',
      to: '1984-12-31',
      exact: false,
    });
  });

  it('shows only the latest search’s results when an older one answers late', async () => {
    const older = deferred<FindResult>();
    findPatients
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(here([row('new')]));
    mount();
    type('lastName', 'Sm');
    await pause();
    type('lastName', 'Smith');
    await pause();
    older.resolve(here([row('old')]));
    await settle();
    expect(localRows()).toEqual(['new']);
  });
});

describe('OMS-REG-DIS-01.73 — Enter on an exact patient ID chooses that patient', () => {
  it('chooses the one living patient whose code is the ID typed', async () => {
    const card = row('ab12');
    findPatients.mockResolvedValue(here([card, row('ab123')]));
    const { onChoose } = mount();
    type('id', 'ab12');
    pressEnter('id');
    await settle();
    expect(onChoose).toHaveBeenCalledWith(card);
  });

  it('chooses on an exact National ID (code2) too', async () => {
    const card = row('p1', { code2: 'N-77' });
    findPatients.mockResolvedValue(here([card]));
    const { onChoose } = mount();
    type('id', 'n-77');
    pressEnter('id');
    await settle();
    expect(onChoose).toHaveBeenCalledWith(card);
  });

  it('chooses no one when two patients have that ID', async () => {
    findPatients.mockResolvedValue(
      here([row('ab12'), row('p2', { code2: 'AB12' })])
    );
    const { onChoose } = mount();
    type('id', 'AB12');
    pressEnter('id');
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('chooses no one when the only match is deceased', async () => {
    findPatients.mockResolvedValue(here([row('ab12', { isDeceased: true })]));
    const { onChoose } = mount();
    type('id', 'AB12');
    pressEnter('id');
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('chooses no one when the search ran on a pause, not Enter', async () => {
    findPatients.mockResolvedValue(here([row('ab12')]));
    const { onChoose } = mount();
    type('id', 'AB12');
    await pause();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('shows the message the caller returns in the dialog', async () => {
    findPatients.mockResolvedValue(here([row('ab12')]));
    const { onChoose } = mount();
    onChoose.mockResolvedValue('Not allowed');
    type('id', 'AB12');
    pressEnter('id');
    await settle();
    expect(
      [...rendered.alerts].some(a => textOf(a.children) === 'Not allowed')
    ).toBe(true);
  });
});

describe('OMS-REG-DIS-01.56 — fewer round trips (#3359)', () => {
  it('asks nothing when typing pauses on one letter, and asks once a second is typed', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('lastName', 'S');
    type('firstName', 'J');
    await pause();
    expect(findPatients).not.toHaveBeenCalled();
    expect(localTable()).toBeUndefined();

    type('lastName', 'Sm');
    await pause();
    expect(findPatients).toHaveBeenCalledOnce();
  });

  it('searches for one letter on Enter', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('lastName', 'S');
    pressEnter();
    expect(findPatients).toHaveBeenCalledOnce();
  });

  it('goes back to the prompt when a search is cut back to one letter', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    mount();
    type('lastName', 'Sm');
    await pause();
    expect(localRows()).toEqual(['a']);
    type('lastName', 'S');
    await pause();
    expect(findPatients).toHaveBeenCalledOnce();
    expect(localTable()).toBeUndefined();
  });

  it('reuses this store’s answer for terms already searched', async () => {
    findPatients
      .mockResolvedValueOnce(here([row('smith')]))
      .mockResolvedValueOnce(here([row('smithers')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    type('lastName', 'Smithe');
    await pause();
    expect(localRows()).toEqual(['smithers']);

    // A backspace: 'Smith' was answered a moment ago.
    type('lastName', 'Smith');
    await pause();
    expect(findPatients).toHaveBeenCalledTimes(2);
    expect(localRows()).toEqual(['smith']);
  });

  it('asks again for terms already searched once a save has been made', async () => {
    findPatients.mockResolvedValue(here([row('smith')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    type('lastName', 'Smithe');
    await pause();
    countWrite();
    countWrite();
    type('lastName', 'Smith');
    await pause();
    expect(findPatients).toHaveBeenCalledTimes(3);
  });

  it('reuses other facilities’ answer when going back to terms with no match here', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients
      .mockResolvedValue(ok([row('c3')]))
      .mockResolvedValueOnce(ok([row('c1')]))
      .mockResolvedValueOnce(ok([row('c2')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    type('lastName', 'Smithe');
    await pause();
    expect(centralRows()).toEqual(['c2']);

    // A backspace: 'Smith' was answered here and elsewhere a moment ago.
    type('lastName', 'Smith');
    await pause();
    expect(findPatients).toHaveBeenCalledTimes(2);
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(2);
    expect(centralRows()).toEqual(['c1']);

    // After a save, both are asked again.
    countWrite();
    countWrite();
    type('lastName', 'Smithe');
    await pause();
    expect(findPatients).toHaveBeenCalledTimes(3);
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(3);
    expect(centralRows()).toEqual(['c3']);
  });

  it('aborts this store’s search when newer terms replace it', async () => {
    const older = deferred<FindResult>();
    findPatients
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(here([row('new')]));
    mount();
    type('lastName', 'Sm');
    await pause();
    const olderSignal = findPatients.mock.calls[0][3] as AbortSignal;
    expect(olderSignal.aborted).toBe(false);
    type('lastName', 'Smith');
    await pause();
    expect(olderSignal.aborted).toBe(true);
  });
});

describe('OMS-REG-DIS-01.57 — when other facilities are searched', () => {
  it('searches them automatically when nothing matches here', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledOnce();
    expect(findOtherFacilityPatients.mock.calls[0][1]).toMatchObject({
      lastName: 'Smith',
    });
    expect(otherFacilitiesShown()).toBe(true);
    expect(centralRows()).toEqual(['c1']);
  });

  it('offers them, rather than searching, when there are matches here', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(findOtherFacilityPatients).not.toHaveBeenCalled();
    expect(otherFacilitiesShown()).toBe(false);
    const offer = button('search-other-facilities-button');
    expect(offer).toBeDefined();
    offer?.onClick();
    await settle();
    expect(findOtherFacilityPatients).toHaveBeenCalledOnce();
    expect(otherFacilitiesShown()).toBe(true);
    // The offer goes once they have been asked.
    expect(button('search-other-facilities-button')).toBeUndefined();
  });

  it('lists a patient from another facility only once, under this store', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('a'), row('c1')]));
    mount();
    type('lastName', 'Smith');
    await pause();
    button('search-other-facilities-button')?.onClick();
    await settle();
    expect(centralRows()).toEqual(['c1']);
  });

  // OMS-REG-DIS-01.84: the central server's other patients, as elsewhere
  it('searches and offers them on the central server too', async () => {
    central = true;
    findPatients.mockResolvedValueOnce(here([]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    mount();
    type('lastName', 'Nobody');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledOnce();
    expect(centralRows()).toEqual(['c1']);

    findPatients.mockResolvedValueOnce(here([row('a')]));
    type('lastName', 'Smith');
    await pause();
    expect(localRows()).toEqual(['a']);
    expect(button('search-other-facilities-button')).toBeDefined();
  });
});

describe('OMS-REG-DIS-01.58 — other facilities out of reach', () => {
  it('warns with Retry, and keeps this store’s results usable', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({ kind: 'unreachable' });
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(centralWarning()).toBe(true);
    expect(texts()).toContain('messages.failed-to-reach-central');
    const retry = buttonLabelled('button.retry');
    expect(retry).toBeDefined();
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    retry?.onClick();
    await settle();
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(2);
    expect(centralWarning()).toBe(false);
    expect(centralRows()).toEqual(['c1']);
  });

  it('says when central was reached but too slow to answer, and pauses it the same', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({ kind: 'slow' });
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(centralWarning()).toBe(true);
    expect(texts()).toContain('messages.central-slow');
    expect(texts()).not.toContain('messages.failed-to-reach-central');
    expect(buttonLabelled('button.retry')).toBeDefined();

    await vi.advanceTimersByTimeAsync(30_000);
    type('lastName', 'Smyth');
    await pause();
    expect(centralAsks()).toBe(1);
    expect(texts()).toContain('messages.other-stores-skipped-slow');
  });

  it('skips asking again within a minute, saying so with a Search other stores button (.70)', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({ kind: 'unreachable' });
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(30_000);
    type('lastName', 'Smyth');
    await pause();
    expect(centralAsks()).toBe(1);
    expect(centralWarning()).toBe(true);
    expect(texts()).toContain('messages.other-stores-skipped');
    const ask = buttonLabelled('button.search-other-stores');
    expect(ask).toBeDefined();

    // The button still asks.
    findOtherFacilityPatients.mockResolvedValue(ok([]));
    ask?.onClick();
    await settle();
    expect(centralAsks()).toBe(2);
    expect(
      (findOtherFacilityPatients.mock.calls.at(-1)?.[1] as FindTerms).lastName
    ).toBe('Smyth');
  });

  // OMS-REG-DIS-01.85
  it("shows this site's patients at other stores while central is still asked", async () => {
    findPatients.mockResolvedValue(here([]));
    let answer: (value: unknown) => void = () => {};
    findOtherFacilityPatients.mockImplementation(
      (_store: string, _terms: FindTerms, options: OtherFacilityOptions) => {
        options.onSite?.({ rows: [row('s1')], more: false });
        return new Promise(resolve => (answer = resolve));
      }
    );
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(centralRows()).toEqual(['s1']);
    expect(centralLoading()).toBe(true);

    answer(ok([row('c1'), row('s1')]));
    await settle();
    expect(centralRows()).toEqual(['c1', 's1']);
    expect(centralLoading()).toBe(false);
  });

  // OMS-REG-DIS-01.85: this site's own patients at other stores don't need
  // central
  it("still lists this site's patients at other stores, under the warning", async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({
      kind: 'unreachable',
      site: { rows: [row('s1')], more: false },
    });
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(centralWarning()).toBe(true);
    expect(centralRows()).toEqual(['s1']);

    // In the minute's pause too, without asking central
    await vi.advanceTimersByTimeAsync(30_000);
    type('lastName', 'Smyth');
    await pause();
    expect(centralAsks()).toBe(1);
    expect(findOtherFacilityPatients.mock.calls.at(-1)?.[2]).toMatchObject({
      skipCentral: true,
    });
    expect(centralRows()).toEqual(['s1']);
    expect(texts()).toContain('messages.other-stores-skipped');
  });

  it("shows none of the last search's rows when this site has none for the new one", async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValueOnce({
      kind: 'unreachable',
      site: { rows: [row('s1')], more: false },
    });
    mount();
    type('lastName', 'Smith');
    await pause();
    expect(centralRows()).toEqual(['s1']);

    findOtherFacilityPatients.mockResolvedValueOnce({
      kind: 'unreachable',
      site: { rows: [], more: false },
    });
    await vi.advanceTimersByTimeAsync(30_000);
    type('lastName', 'Nobody');
    await pause();
    expect(texts()).toContain('messages.other-stores-skipped');
    expect(centralRows() ?? []).toEqual([]);
  });

  it("pages this site's patients by themselves in the minute's pause", async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({
      kind: 'unreachable',
      site: { rows: [row('s1')], more: true },
    });
    mount();
    type('lastName', 'Smith');
    await pause();
    await vi.advanceTimersByTimeAsync(30_000);
    type('lastName', 'Smyth');
    await pause();
    const pagination = centralTable()?.props.pagination as
      { onOffsetChange: (offset: number) => void } | undefined;
    pagination?.onOffsetChange(50);
    await settle();
    expect(findOtherFacilityPatients.mock.calls.at(-1)?.[2]).toMatchObject({
      offset: 50,
      skipCentral: true,
    });
  });

  it('asks by itself again once the minute is up (.70)', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({ kind: 'unreachable' });
    mount();
    type('lastName', 'Smith');
    await pause();
    await vi.advanceTimersByTimeAsync(60_000);
    type('lastName', 'Smyth');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(2);
  });

  it('forgets an earlier outage when the dialog is opened again (.70)', async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue({ kind: 'unreachable' });
    const { setOpen } = mount();
    type('lastName', 'Smith');
    await pause();
    setOpen(false);
    setOpen(true);
    type('lastName', 'Smyth');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(2);
  });
});

describe('OMS-REG-DIS-01.69 — the other-facilities results across a new search', () => {
  const searchNoMatchThenType = async () => {
    findPatients.mockResolvedValueOnce(here([]));
    findOtherFacilityPatients.mockResolvedValueOnce(ok([row('c1')]));
    const mounted = mount();
    type('lastName', 'Smith');
    await pause();
    expect(otherFacilitiesShown()).toBe(true);
    return mounted;
  };

  it('stays while this store’s new results load, and goes when they have matches', async () => {
    await searchNoMatchThenType();
    const next = deferred<FindResult>();
    findPatients.mockReturnValueOnce(next.promise);
    type('firstName', 'Jo');
    await pause();
    expect(otherFacilitiesShown()).toBe(true);
    expect(centralRows()).toEqual(['c1']);
    next.resolve(here([row('a')]));
    await settle();
    expect(otherFacilitiesShown()).toBe(false);
  });

  it('is searched again when the new search has no matches here either', async () => {
    await searchNoMatchThenType();
    findPatients.mockResolvedValueOnce(here([]));
    findOtherFacilityPatients.mockResolvedValueOnce(ok([row('c2')]));
    type('firstName', 'Jo');
    await pause();
    expect(findOtherFacilityPatients).toHaveBeenCalledTimes(2);
    expect(centralRows()).toEqual(['c2']);
  });

  it('drops a reply for the old terms that arrives after a new search began', async () => {
    findPatients.mockResolvedValueOnce(here([]));
    const late = deferred<CentralFind>();
    findOtherFacilityPatients.mockReturnValueOnce(late.promise);
    mount();
    type('lastName', 'Smith');
    await pause();
    findPatients.mockResolvedValueOnce(here([row('a')]));
    type('firstName', 'Jo');
    await pause();
    late.resolve(ok([row('stale')]));
    await settle();
    expect(otherFacilitiesShown()).toBe(false);
  });

  it('goes when the fields are cleared', async () => {
    await searchNoMatchThenType();
    type('lastName', '');
    await pause();
    expect(otherFacilitiesShown()).toBe(false);
    expect(localTable()).toBeUndefined();
  });
});

describe('OMS-REG-DIS-01.61 — New patient starts the form from the search', () => {
  it('hands on the typed names, trimmed, and a full date of birth', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    const { onCreatePatient } = mount();
    type('lastName', ' Smith ');
    type('firstName', 'Jo ');
    type('dateOfBirth', '14/03/1984');
    button('create-patient-button')?.onClick();
    expect(onCreatePatient).toHaveBeenCalledWith({
      lastName: 'Smith',
      firstName: 'Jo',
      dateOfBirth: '1984-03-14',
    });
  });

  it('leaves the date of birth out when only a year or month was typed', () => {
    const { onCreatePatient } = mount();
    type('dateOfBirth', '3/1984');
    button('create-patient-button')?.onClick();
    expect(onCreatePatient.mock.calls[0][0].dateOfBirth).toBeNull();
  });

  it('is not offered when the caller gives no create action', () => {
    mount({}, { canCreate: false });
    expect(button('create-patient-button')).toBeUndefined();
  });
});

describe('OMS-REG-DIS-03.84 — New patient without patient-mutate permission', () => {
  const reason = () =>
    [...rendered.tooltips].find(
      p => p.triggerTestId === 'create-patient-disabled-reason'
    );
  // Search for someone who isn't here, so the empty results offer Create a
  // new one.
  const searchNoMatch = async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue(ok([]));
    type('lastName', 'Nobody');
    await pause();
    localTable()?.resolved.empty();
  };

  it('is enabled, with no reason, for a user who may create patients', async () => {
    mount();
    await searchNoMatch();
    expect(button('create-patient-button')?.disabled).toBeFalsy();
    expect(button('nothing-here-create-button')?.disabled).toBeFalsy();
    expect(reason()).toBeUndefined();
  });

  it('stays visible but disabled, with the reason beside it, for a user who may not', async () => {
    setCanMutatePatients(false);
    mount();
    await searchNoMatch();
    expect(button('create-patient-button')?.disabled).toBe(true);
    expect(button('nothing-here-create-button')?.disabled).toBe(true);
    expect(reason()?.text).toBe('messages.create-patient-not-allowed');
  });

  it('follows the permission when it changes on an open search', () => {
    mount();
    expect(button('create-patient-button')?.disabled).toBeFalsy();
    setCanMutatePatients(false);
    expect(button('create-patient-button')?.disabled).toBe(true);
    expect(reason()?.text).toBe('messages.create-patient-not-allowed');
    setCanMutatePatients(true);
    expect(button('create-patient-button')?.disabled).toBeFalsy();
    expect(reason()).toBeUndefined();
  });

  it('still lets a patient be chosen', async () => {
    setCanMutatePatients(false);
    findPatients.mockResolvedValue(here([row('a')]));
    const { onChoose } = mount();
    type('lastName', 'Smith');
    await pause();
    (localTable()?.props.onRowClick as (r: PatientFindRow) => void)(row('a'));
    await settle();
    expect(onChoose).toHaveBeenCalledWith(row('a'));
  });
});

describe('the search — each opening starts blank', () => {
  it('clears the results when opened again', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    const { setOpen } = mount();
    type('lastName', 'Smith');
    await pause();
    expect(localRows()).toEqual(['a']);
    setOpen(false);
    setOpen(true);
    expect(localTable()).toBeUndefined();
  });

  it('lists this store’s recent patients before anything is typed, when asked (.74)', async () => {
    recentPatients.mockResolvedValue([row('r1')]);
    mount({ showRecent: true });
    await settle();
    expect(recentPatients).toHaveBeenCalledWith('store', 10);
    const recent = recentTable();
    expect((recent?.props.rows as PatientFindRow[]).map(r => r.id)).toEqual([
      'r1',
    ]);
  });

  it('skips recent patients for a user who cannot read dispensing records (.74)', async () => {
    canReadDispensing = false;
    try {
      mount({ showRecent: true });
      await settle();
      expect(recentPatients).not.toHaveBeenCalled();
    } finally {
      canReadDispensing = true;
    }
  });
});

describe('Cancel while a patient is being chosen', () => {
  const findAtOtherFacilities = async () => {
    findPatients.mockResolvedValue(here([]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    const mounted = mount();
    type('lastName', 'Smith');
    await pause();
    return mounted;
  };
  const chooseFromCentral = () =>
    (centralTable()?.props.onRowClick as (r: PatientFindRow) => void)(
      row('c1')
    );

  it('drops the choice when Cancel is pressed while linking', async () => {
    const { onChoose } = await findAtOtherFacilities();
    const link = deferred<{ kind: 'ok' }>();
    linkPatientToStore.mockReturnValue(link.promise);
    chooseFromCentral();
    const cancel = button('dialog-button-cancel');
    expect(cancel?.disabled).toBe(false);
    cancel?.onClick();
    link.resolve({ kind: 'ok' });
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('drops the choice when the dialog is reopened while linking', async () => {
    const { onChoose, setOpen } = await findAtOtherFacilities();
    const link = deferred<{ kind: 'ok' }>();
    linkPatientToStore.mockReturnValue(link.promise);
    chooseFromCentral();
    setOpen(false);
    setOpen(true);
    link.resolve({ kind: 'ok' });
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('chooses once linked when nothing was cancelled', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockResolvedValue({ kind: 'ok' });
    chooseFromCentral();
    await settle();
    expect(onChoose).toHaveBeenCalledWith(row('c1'));
  });

  it('holds Cancel, and shows the table loading, while the caller acts', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    const { onChoose } = mount();
    const acting = deferred<undefined>();
    onChoose.mockReturnValue(acting.promise);
    type('lastName', 'Smith');
    await pause();
    (localTable()?.props.onRowClick as (r: PatientFindRow) => void)(row('a'));
    expect(button('dialog-button-cancel')?.disabled).toBe(true);
    expect(localTable()?.props.loading).toBe(true);
    acting.resolve(undefined);
    await settle();
    expect(button('dialog-button-cancel')?.disabled).toBe(false);
    expect(localTable()?.props.loading).toBe(false);
  });

  it('keeps "Getting patient…" up, not this store’s table loading, while the caller acts on a linked patient', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockResolvedValue({ kind: 'ok' });
    const acting = deferred<undefined>();
    onChoose.mockReturnValue(acting.promise);
    chooseFromCentral();
    await settle();
    const linking = () =>
      [...rendered.alerts].some(a => a.testId === 'patient-search-linking');
    expect(linking()).toBe(true);
    expect(localTable()?.props.loading).toBe(false);
    expect(button('dialog-button-cancel')?.disabled).toBe(true);
    acting.resolve(undefined);
    await settle();
    expect(linking()).toBe(false);
  });

  it('offers Retry and Cancel when linking fails, and Retry links again', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockResolvedValueOnce({
      kind: 'unreachable',
      message: '',
    });
    chooseFromCentral();
    await settle();
    expect(
      [...rendered.alerts].some(a => a.testId === 'patient-search-link-failed')
    ).toBe(true);
    linkPatientToStore.mockResolvedValueOnce({ kind: 'ok' });
    button('patient-search-link-retry')?.onClick();
    await settle();
    expect(linkPatientToStore).toHaveBeenCalledTimes(2);
    expect(onChoose).toHaveBeenCalledWith(row('c1'));
  });

  it('OMS-REG-DIS-01.89 — says the record hasn’t reached this site, chooses no one, and Retry after the sync chooses them', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockResolvedValueOnce({ kind: 'notHereYet' });
    chooseFromCentral();
    await settle();
    expect(
      [...rendered.alerts].some(a => a.testId === 'patient-search-link-failed')
    ).toBe(true);
    expect(texts()).toContain('messages.patient-arrives-next-sync');
    expect(onChoose).not.toHaveBeenCalled();
    linkPatientToStore.mockResolvedValueOnce({ kind: 'ok' });
    button('patient-search-link-retry')?.onClick();
    await settle();
    expect(onChoose).toHaveBeenCalledWith(row('c1'));
  });

  it('lets Escape and × abandon a link, as Cancel does, but not the caller’s action', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockReturnValue(new Promise(() => {}));
    chooseFromCentral();
    expect(dialogProps.dismissable).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('drops an Enter’s exact-ID choice when Cancel is pressed before the search answers', async () => {
    const reply = deferred<FindResult>();
    findPatients.mockReturnValue(reply.promise);
    const { onChoose } = mount();
    type('id', 'AB12');
    pressEnter('id');
    button('dialog-button-cancel')?.onClick();
    reply.resolve(here([row('ab12')]));
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('clears a failed link, and shows the table loading, when someone here is chosen instead', async () => {
    findPatients.mockResolvedValue(here([row('a')]));
    findOtherFacilityPatients.mockResolvedValue(ok([row('c1')]));
    const { onChoose } = mount();
    type('lastName', 'Smith');
    await pause();
    button('search-other-facilities-button')?.onClick();
    await settle();
    linkPatientToStore.mockResolvedValue({ kind: 'unreachable', message: '' });
    chooseFromCentral();
    await settle();
    const failed = () =>
      [...rendered.alerts].some(a => a.testId === 'patient-search-link-failed');
    expect(failed()).toBe(true);
    const acting = deferred<undefined>();
    onChoose.mockReturnValue(acting.promise);
    (localTable()?.props.onRowClick as (r: PatientFindRow) => void)(row('a'));
    expect(failed()).toBe(false);
    expect(localTable()?.props.loading).toBe(true);
    acting.resolve(undefined);
    await settle();
  });

  it('returns to the results on the failed link’s Cancel, choosing no one', async () => {
    const { onChoose } = await findAtOtherFacilities();
    linkPatientToStore.mockResolvedValue({ kind: 'unreachable', message: '' });
    chooseFromCentral();
    await settle();
    button('patient-search-link-cancel')?.onClick();
    await settle();
    expect(
      [...rendered.alerts].some(a => a.testId === 'patient-search-link-failed')
    ).toBe(false);
    expect(centralRows()).toEqual(['c1']);
    expect(onChoose).not.toHaveBeenCalled();
  });
});
