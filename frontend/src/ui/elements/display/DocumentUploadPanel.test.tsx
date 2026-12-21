import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';

/*
 * The panel's `disabledReason` (ui-standards/validation § permission gating):
 * a user without the record's change permission keeps the upload zone and
 * each row's remove action on screen, disabled with the reason, rather than
 * having them hidden or refused on click. The remove button and the upload
 * section are stand-ins that record their props; how each shows the reason
 * is IconButton.test and DocumentUploadSection.test.
 */

interface RemoveProps {
  'data-testid'?: string;
  disabled?: boolean;
  disabledReason?: string;
}
interface SectionProps {
  disabledReason?: string;
}
const removeButtons: RemoveProps[] = [];
const sections: SectionProps[] = [];

vi.mock('../buttons/IconButton', () => ({
  IconButton: (props: RemoveProps) => {
    if (props['data-testid'] === 'document-remove-button')
      removeButtons.push(props);
    return 'icon-button';
  },
}));
vi.mock('./DocumentUploadSection', () => ({
  DocumentUploadSection: (props: SectionProps) => {
    sections.push(props);
    return 'upload-section';
  },
}));

import { DocumentUploadPanel } from './DocumentUploadPanel';

afterEach(() => {
  removeButtons.length = 0;
  sections.length = 0;
});

const REASON = "You don't have permission to edit equipment";

const render = (disabledReason?: string) =>
  createRoot(dispose => {
    <DocumentUploadPanel
      documents={[
        { id: 'a', fileName: 'manual.pdf' },
        { id: 'b', fileName: 'warranty.pdf' },
      ]}
      onUpload={() => {}}
      onDelete={() => {}}
      disabledReason={disabledReason}
    />;
    dispose();
  });

describe('DocumentUploadPanel disabled with a reason', () => {
  it('keeps the upload zone and every remove action, disabled with the reason', () => {
    render(REASON);
    expect(sections.map(section => section.disabledReason)).toEqual([REASON]);
    expect(removeButtons).toHaveLength(2);
    for (const button of removeButtons) {
      expect(button.disabled).toBe(true);
      expect(button.disabledReason).toBe(REASON);
    }
  });

  it('leaves them enabled when no reason is given', () => {
    render(undefined);
    expect(sections.map(section => section.disabledReason)).toEqual([
      undefined,
    ]);
    expect(removeButtons.map(button => button.disabled)).toEqual([
      false,
      false,
    ]);
  });
});
