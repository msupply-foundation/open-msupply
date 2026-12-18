import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '@/ui/utils/fakeDom';
import { DocumentsTab } from './DocumentsTab';
import type { AssetDetailFragment } from '../equipment.generated';

/*
 * The Documents tab's permission gate (OMS-REG-CCE-06.55; rules › permissions).
 * Adding or removing the equipment's own documents needs the asset change
 * permission; without it the detail view passes its `editReason()`, and the
 * upload zone and each Delete stay on screen, disabled with that reason. The
 * panel is a stand-in that records its props, rendered into ui/utils/fakeDom;
 * the panel's own handling of `disabledReason` is DocumentUploadPanel.test.
 */

interface PanelProps {
  listHeading?: string;
  onUpload?: unknown;
  disabledReason?: string;
}
const panels: PanelProps[] = [];

vi.mock('@/intl', () => ({ t: (key: string) => key }));
vi.mock('@/ui/elements/display/DocumentUploadPanel', () => ({
  DocumentUploadPanel: (props: PanelProps) => {
    panels.push(props);
    return 'panel';
  },
}));

afterEach(() => {
  panels.length = 0;
});

const asset = {
  id: 'asset-1',
  documents: {
    nodes: [{ id: 'file-1', fileName: 'manual.pdf', totalBytes: 10 }],
  },
} as unknown as AssetDetailFragment;

const render = (editReason?: string) =>
  createRoot(dispose => {
    // Rendering the tab runs its JSX, mounting both panel stand-ins.
    const resolve = (value: unknown): unknown =>
      typeof value === 'function' ? resolve((value as () => unknown)()) : value;
    resolve(
      <DocumentsTab
        asset={asset}
        editReason={editReason}
        onChanged={() => {}}
      />
    );
    dispose();
  });

/** The equipment's own documents: the panel that takes uploads. */
const ownDocuments = () => panels.filter(panel => panel.onUpload);

describe('DocumentsTab permission gate', () => {
  it('.55 disables the equipment documents with the reason when the user cannot edit equipment', () => {
    render('messages.edit-equipment-not-allowed');
    expect(ownDocuments().map(panel => panel.disabledReason)).toEqual([
      'messages.edit-equipment-not-allowed',
    ]);
  });

  it('leaves them enabled for a user who can edit equipment', () => {
    render(undefined);
    expect(ownDocuments()).toHaveLength(1);
    expect(ownDocuments()[0]!.disabledReason).toBeUndefined();
  });
});
