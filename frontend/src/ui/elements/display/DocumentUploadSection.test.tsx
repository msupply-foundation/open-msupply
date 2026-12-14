import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import { FakeElement, fire, press } from '../../utils/fakeDom';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';

/*
 * The documents panel's refused-file dialog (F-014): a pick or drop that
 * includes a file the zone refuses opens a dialog naming each refused file
 * with its reason and saying what the zone takes, while the accepted files
 * from the same pick upload as usual; a pick with nothing refused opens no
 * dialog.
 *
 * The section renders into ui/utils/fakeDom with the real UploadZone, so the
 * files reach it the way a browser hands them over: a drop's `dataTransfer`,
 * or the hidden input's `change`. Only `Dialog` is a stand-in: fakeDom has no
 * native <dialog> or showModal, so it renders its title, body and actions
 * into a plain element carrying the dialog's test id.
 */
vi.mock('../feedback/Dialog', async () => {
  const { insert } = await import('solid-js/web');
  return {
    Dialog: (p: {
      testId: string;
      title: string;
      children: unknown;
      actions: unknown;
    }) => {
      const dialog = document.createElement('div');
      dialog.setAttribute('data-testid', p.testId);
      const title = document.createElement('h2');
      insert(title, () => p.title);
      const body = document.createElement('div');
      insert(body, () => [p.children, p.actions] as never);
      dialog.appendChild(title);
      dialog.appendChild(body);
      return dialog;
    },
  };
});

import { DocumentUploadSection } from './DocumentUploadSection';

setDictionaries({ en: commonEn });
setLocale('en');

const ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp';
const MAX = 50 * 1024 * 1024;
const ACCEPTS =
  'You can upload PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG, or WebP files, up to 50.0 MB each.';

const file = (name: string, size = 10): File =>
  ({ name, type: '', size }) as File;

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const byTestId = (root: FakeElement, id: string) =>
  root.all().filter(el => el.getAttribute('data-testid') === id);

const mount = (
  accept: string | undefined = ACCEPT,
  maxSize = MAX,
  headingHidden?: boolean,
  disabledReason?: string
) => {
  const onUpload = vi.fn();
  const root = createRoot(d => {
    dispose = d;
    return (
      <div>
        <DocumentUploadSection
          onUpload={onUpload}
          accept={accept}
          maxSize={maxSize}
          headingHidden={headingHidden}
          disabledReason={disabledReason}
        />
      </div>
    );
  }) as unknown as FakeElement;
  const input = byTestId(root, 'document-upload-input')[0]!;
  // The zone is the input's parent: it takes the drop.
  const zone = input.parentNode as FakeElement;
  const drop = (files: File[]) =>
    fire(zone, 'drop', { dataTransfer: { files } } as never);
  // A pick through Browse: the picker fills the hidden input's files.
  const pick = (files: File[]) => {
    Object.assign(input, { files, value: 'picked' });
    fire(input, 'change');
  };
  const dialog = () => byTestId(root, 'document-upload-refused-modal')[0];
  /** The open dialog, read: title, each refused file's line, the accepts. */
  const read = () => {
    const open = dialog();
    expect(open).toBeDefined();
    const texts = (id: string) => byTestId(open!, id).map(el => el.textContent);
    return {
      title: open!.all().find(el => el.tagName === 'h2')?.textContent,
      files: texts('document-upload-refused-file'),
      accepts: texts('document-upload-accepts'),
    };
  };
  const browse = root.all().find(el => el.tagName === 'button')!;
  return { root, onUpload, drop, pick, dialog, read, browse };
};

describe('DocumentUploadSection refused-file dialog', () => {
  it('opens on a refused file dropped on the zone, naming it and what the zone takes', () => {
    const { drop, read, onUpload } = mount();
    drop([file('tool.exe')]);
    expect(read()).toEqual({
      title: "This file can't be uploaded",
      files: ["'tool.exe' is not a supported file type"],
      accepts: [ACCEPTS],
    });
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('uploads the accepted files of a mixed drop and names each refused one', () => {
    const { drop, read, onUpload } = mount();
    const good = file('count.csv');
    drop([file('tool.exe'), good, file('huge.pdf', MAX + 1)]);
    expect(onUpload).toHaveBeenCalledWith([good]);
    const shown = read();
    expect(shown.title).toBe("Some files can't be uploaded");
    expect(shown.files).toEqual([
      "'tool.exe' is not a supported file type",
      "'huge.pdf' exceeds the maximum file size of 50.0 MB",
    ]);
  });

  it('opens on a file picked through Browse that is too big', () => {
    const { pick, read } = mount();
    pick([file('huge.pdf', MAX + 1)]);
    expect(read().files).toEqual([
      "'huge.pdf' exceeds the maximum file size of 50.0 MB",
    ]);
  });

  it('opens no dialog when nothing in the pick is refused', () => {
    const { pick, dialog, onUpload } = mount();
    pick([file('count.csv'), file('notes.txt')]);
    expect(onUpload).toHaveBeenCalledOnce();
    expect(dialog()).toBeUndefined();
  });

  it('closes on OK', () => {
    const { drop, dialog } = mount();
    drop([file('tool.exe')]);
    const ok = byTestId(dialog()!, 'dialog-button-ok')[0]!;
    press(ok);
    expect(dialog()).toBeUndefined();
  });

  it('gives only the size limit when the accept list cannot be named', () => {
    const { drop, read } = mount('.pdf,image/*');
    drop([file('tool.exe')]);
    expect(read().accepts).toEqual(['Each file can be up to 50.0 MB.']);
  });

  it('describes the Browse button with what the zone takes, before any pick', () => {
    const { root, browse, dialog } = mount();
    const id = browse.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    const description = root.all().filter(el => el.getAttribute('id') === id);
    expect(description).toHaveLength(1);
    // Solid sets `hidden` as a property.
    expect((description[0] as unknown as { hidden: unknown }).hidden).toBe(
      true
    );
    expect(description[0]!.textContent).toBe(ACCEPTS);
    expect(dialog()).toBeUndefined();
  });

  it('describes it with the size limit alone when the types cannot be named', () => {
    const { root, browse } = mount('.pdf,image/*');
    const id = browse.getAttribute('aria-describedby');
    const description = root.all().find(el => el.getAttribute('id') === id);
    expect(description?.textContent).toBe('Each file can be up to 50.0 MB.');
  });
});

// The panel's `headingsHidden`, for a panel in a card titled for its
// documents (OMS-REG-PRCM-PLN-03.16).
describe('DocumentUploadSection heading', () => {
  const headings = (root: FakeElement) =>
    root
      .all()
      .filter(el => el.tagName === 'h3')
      .map(el => el.textContent);

  it('shows "Upload documents" by default', () => {
    expect(headings(mount().root)).toEqual(['Upload documents']);
  });

  it('.16 leaves the heading out when hidden, keeping the zone', () => {
    const { root } = mount(ACCEPT, MAX, true);
    expect(headings(root)).toEqual([]);
    expect(byTestId(root, 'document-upload-input')).toHaveLength(1);
  });
});

// A user without the record's change permission sees the zone, disabled; the
// reason is the page's read-only notice on screen, and the Browse button's
// description for a screen reader (ui-standards/validation § permission
// gating; OMS-REG-CCE-06.55 for equipment documents).
describe('DocumentUploadSection disabled with a reason', () => {
  const REASON = "You don't have permission to edit equipment";

  it('.55 disables the zone, with the reason hidden for a screen reader, and takes no file', () => {
    const { root, onUpload, drop, browse } = mount(ACCEPT, MAX, false, REASON);
    // Solid sets `disabled` as a property.
    expect((browse as unknown as { disabled: unknown }).disabled).toBe(true);
    const id = browse.getAttribute('aria-describedby')!.split(' ')[0];
    const reason = root.all().find(el => el.getAttribute('id') === id);
    expect(reason?.textContent).toBe(REASON);
    // A static `hidden` is set as an attribute.
    expect(reason!.getAttribute('hidden')).not.toBeNull();
    drop([file('report.pdf')]);
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('.55 describes the Browse button with the reason as well as what the zone takes', () => {
    const { root, browse } = mount(ACCEPT, MAX, false, REASON);
    const texts = browse
      .getAttribute('aria-describedby')!
      .split(' ')
      .map(
        id => root.all().find(el => el.getAttribute('id') === id)?.textContent
      );
    expect(texts).toEqual([REASON, ACCEPTS]);
  });

  it('shows no reason and takes files when none is given', () => {
    const { onUpload, drop, browse } = mount();
    expect(browse.getAttribute('aria-describedby')!.split(' ')).toHaveLength(1);
    drop([file('report.pdf')]);
    expect(onUpload).toHaveBeenCalledTimes(1);
  });
});
