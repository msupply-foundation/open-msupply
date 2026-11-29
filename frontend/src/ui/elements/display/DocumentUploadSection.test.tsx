import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { partitionFiles, type FileRejection } from '../inputs/uploadFiles';

/*
 * The documents panel's refused-file dialog (F-014): a pick or drop that
 * includes a file the zone refuses opens a dialog naming each refused file
 * with its reason and saying what the zone takes, while the accepted files
 * from the same pick upload as usual; a pick with nothing refused opens no
 * dialog. The library components are stand-ins that record their props (this
 * node run has no DOM), and the zone's pick is played the way UploadZone
 * plays it: `partitionFiles`, refused files to `onRejected`, accepted ones to
 * `onFiles`.
 */

interface ZoneProps {
  describedBy?: string;
  onFiles: (files: File[]) => void;
  onRejected: (rejections: FileRejection<File>[]) => void;
  accept?: string;
  maxSize?: number;
}
interface DialogProps {
  title: string;
  testId: string;
  onClose: () => void;
  actions: unknown;
  children: unknown;
}
interface TextProps {
  children: unknown;
  variant?: string;
  'data-testid'?: string;
  id?: string;
  hidden?: boolean;
}
interface ButtonProps {
  onClick: () => void;
  'data-testid'?: string;
}

const shown: {
  zone?: ZoneProps;
  dialogs: DialogProps[];
  texts: TextProps[];
  ok?: ButtonProps;
} = { dialogs: [], texts: [] };

// Reads a JSX child the stand-ins returned, so conditional content renders.
const resolve = (value: unknown): unknown =>
  typeof value === 'function'
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

vi.mock('../inputs/UploadZone', () => ({
  UploadZone: (p: ZoneProps) => {
    shown.zone = p;
    return 'zone';
  },
}));
vi.mock('../feedback/Dialog', () => ({
  Dialog: (p: DialogProps) => {
    shown.dialogs.push(p);
    return 'dialog';
  },
}));
vi.mock('../buttons/StandardButtons', () => ({
  OkButton: (p: ButtonProps) => {
    shown.ok = p;
    return 'ok';
  },
}));
vi.mock('../typography/Text', () => ({
  Text: (p: TextProps) => {
    shown.texts.push(p);
    return p.children;
  },
}));
vi.mock('../../icons', () => ({ AlertTriangleIcon: () => '' }));
vi.mock('./DocumentUploadPanel.module.css', () => ({ default: {} }));

import { DocumentUploadSection } from './DocumentUploadSection';

setDictionaries({ en: commonEn });
setLocale('en');

const ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp';
const MAX = 50 * 1024 * 1024;

const file = (name: string, size = 10): File =>
  ({ name, type: '', size }) as File;

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete shown.zone;
  delete shown.ok;
  shown.dialogs = [];
  shown.texts = [];
});

const mount = (
  accept: string | undefined = ACCEPT,
  maxSize = MAX,
  headingHidden?: boolean
) => {
  const onUpload = vi.fn();
  const onRejected = vi.fn();
  let rendered: unknown;
  createRoot(d => {
    dispose = d;
    rendered = DocumentUploadSection({
      onUpload,
      onRejected,
      accept,
      maxSize,
      headingHidden,
    });
  });
  // What the section renders now: heading, zone, and — while one is open —
  // the dialog. Solid builds the dialog once, when it opens, so whether it
  // is open is read from the output, and its props from the last one built.
  const read = () => {
    open = (resolve(rendered) as unknown[]).flat(Infinity).includes('dialog');
  };
  read();
  // A pick or drop, played as UploadZone plays it.
  const pick = (files: File[]) => {
    const zone = shown.zone!;
    const { accepted, rejected } = partitionFiles(files, {
      accept: zone.accept,
      maxSize: zone.maxSize,
    });
    if (rejected.length > 0) zone.onRejected(rejected);
    if (accepted.length > 0) zone.onFiles(accepted);
    read();
  };
  return { onUpload, onRejected, pick, read };
};

let open = false;

/** The open dialog, its body read: title, each file's line, the accepts. */
const dialog = () => {
  expect(open).toBe(true);
  const current = shown.dialogs.at(-1)!;
  shown.texts = [];
  // Read under a root of its own, disposed at once: the title and the body
  // track the refused files, and read outside an owner they would outlive the
  // dialog and re-run on its stale files once it closes.
  return createRoot(disposeRead => {
    resolve(current.children);
    resolve(current.actions);
    const byTestId = (id: string) =>
      shown.texts
        .filter(text => text['data-testid'] === id)
        .map(text => resolve(text.children));
    const read = {
      testId: current.testId,
      title: current.title,
      files: byTestId('document-upload-refused-file'),
      accepts: byTestId('document-upload-accepts'),
    };
    disposeRead();
    return read;
  });
};

describe('DocumentUploadSection refused-file dialog', () => {
  it('opens on a refused file, naming it and what the zone takes', () => {
    const { pick, onUpload, onRejected } = mount();
    pick([file('tool.exe')]);
    const shownDialog = dialog();
    expect(shownDialog.testId).toBe('document-upload-refused-modal');
    expect(shownDialog.title).toBe("This file can't be uploaded");
    expect(shownDialog.files).toEqual([
      "'tool.exe' is not a supported file type",
    ]);
    expect(shownDialog.accepts).toEqual([
      'You can upload PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG, or WebP files, up to 50.0 MB each.',
    ]);
    expect(onUpload).not.toHaveBeenCalled();
    // The caller still hears of it.
    expect(onRejected).toHaveBeenCalledOnce();
  });

  it('uploads the accepted files of a mixed pick and names each refused one', () => {
    const { pick, onUpload } = mount();
    const good = file('count.csv');
    pick([file('tool.exe'), good, file('huge.pdf', MAX + 1)]);
    expect(onUpload).toHaveBeenCalledWith([good]);
    const shownDialog = dialog();
    expect(shownDialog.title).toBe("Some files can't be uploaded");
    expect(shownDialog.files).toEqual([
      "'tool.exe' is not a supported file type",
      "'huge.pdf' exceeds the maximum file size of 50.0 MB",
    ]);
  });

  it('opens no dialog when nothing in the pick is refused', () => {
    const { pick, onUpload, onRejected } = mount();
    pick([file('count.csv'), file('notes.txt')]);
    expect(onUpload).toHaveBeenCalledOnce();
    expect(onRejected).not.toHaveBeenCalled();
    expect(open).toBe(false);
    expect(shown.dialogs).toHaveLength(0);
  });

  it('closes on OK', () => {
    const { pick, read } = mount();
    pick([file('tool.exe')]);
    dialog();
    shown.ok!.onClick();
    read();
    expect(open).toBe(false);
  });

  it('gives only the size limit when the accept list cannot be named', () => {
    const { pick } = mount('.pdf,image/*');
    pick([file('tool.exe')]);
    expect(dialog().accepts).toEqual(['Each file can be up to 50.0 MB.']);
  });

  it('describes the Browse button with what the zone takes, before any pick', () => {
    mount();
    const id = shown.zone!.describedBy;
    expect(id).toBeTruthy();
    const description = shown.texts.filter(text => text.id === id);
    expect(description).toHaveLength(1);
    expect(description[0]!.hidden).toBe(true);
    expect(resolve(description[0]!.children)).toBe(
      'You can upload PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG, or WebP files, up to 50.0 MB each.'
    );
    expect(open).toBe(false);
  });

  it('describes it with the size limit alone when the types cannot be named', () => {
    mount('.pdf,image/*');
    const id = shown.zone!.describedBy;
    const description = shown.texts.find(text => text.id === id);
    expect(resolve(description?.children)).toBe(
      'Each file can be up to 50.0 MB.'
    );
  });
});

// The panel's `headingsHidden`, for a panel in a card titled for its
// documents (OMS-REG-PRCM-PLN-03.16).
describe('DocumentUploadSection heading', () => {
  const headings = () =>
    shown.texts
      .filter(text => text.variant === 'heading')
      .map(text => resolve(text.children));

  it('shows "Upload documents" by default', () => {
    mount();
    expect(headings()).toEqual(['Upload documents']);
  });

  it('.16 leaves the heading out when hidden, keeping the zone', () => {
    mount(ACCEPT, MAX, true);
    expect(headings()).toEqual([]);
    expect(shown.zone).toBeDefined();
  });
});
