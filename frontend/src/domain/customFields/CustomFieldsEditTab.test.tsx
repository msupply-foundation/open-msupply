import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The editable custom-fields tab under the post-sync refresh
 * (OMS-REG-SYNC-03.32): a completed sync run refetches the definitions of
 * every scope a screen has read, and a refetch that returns the same
 * definitions must change nothing on screen. The tab gates its form on the
 * definitions' `loading()`, so if a refetch read as loading the form would be
 * torn down and rebuilt, and the field being typed in would lose focus. The
 * definitions cache is the real one over a mocked server that answers with an
 * equal but fresh response each time; the field and the library components
 * are stand-ins that count how often they mount.
 */

const mounts = vi.hoisted(() => ({ spinner: 0, input: 0 }));
const server = vi.hoisted(() => ({ reads: 0 }));

vi.mock('../../api/graphql', () => ({
  graphqlFetch: vi.fn(async () => {
    server.reads++;
    return {
      kind: 'success',
      data: {
        customFields: {
          nodes: [
            {
              id: 'cf-1',
              key: 'notes',
              name: 'Notes',
              valueType: 'TEXT',
              kind: 'STANDARD',
              displayMode: 'VISIBLE',
              options: [],
            },
          ],
        },
      },
    };
  }),
}));
vi.mock('./CustomFieldInput', () => ({
  CustomFieldInput: () => {
    mounts.input++;
    return 'input';
  },
}));
vi.mock('../../ui/elements/feedback/Spinner', () => ({
  Spinner: () => {
    mounts.spinner++;
    return 'spinner';
  },
}));
const passThrough = vi.hoisted(() => (p: { children?: unknown }) => p.children);
vi.mock('../../ui/layout/ContentContainer/ContentContainer', () => ({
  ContentContainer: passThrough,
}));
vi.mock('../../ui/layout/Form/FormSection', () => ({
  FormSection: passThrough,
}));
vi.mock('../../ui/layout/Form/FormColumns', () => ({
  FormColumns: passThrough,
}));
vi.mock('../../ui/layout/Form/FormColumn', () => ({ FormColumn: passThrough }));
vi.mock('../../ui/layout/Stack/Stack', () => ({ Stack: passThrough }));
vi.mock('../../ui/layout/Stack/HStack', () => ({ HStack: passThrough }));
vi.mock('../../ui/elements/buttons/StandardButtons', () => ({
  SaveButton: () => 'save',
}));
vi.mock('../../ui/elements/feedback/ConfirmDialog', () => ({
  ConfirmDialog: () => 'confirm',
}));
vi.mock('../../ui/elements/feedback/EmptyState', () => ({
  EmptyState: () => 'empty',
}));
vi.mock('../confirmOnLeave', () => ({
  createConfirmOnLeave: () => ({
    open: () => false,
    confirm: () => {},
    cancel: () => {},
  }),
}));
vi.mock('../../intl', () => ({ t: (key: string) => key }));

import { CustomFieldsEditTab } from './CustomFieldsEditTab';
import { invalidateCustomFieldDefinitions } from './customFieldsResource';

const settle = () => new Promise<void>(r => setTimeout(r));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

describe('the custom-fields edit tab across a post-sync refetch', () => {
  it('keeps the field mounted, with no spinner, when the refetch returns the same definitions', async () => {
    createRoot(d => {
      dispose = d;
      return CustomFieldsEditTab({
        scope: 'NAME',
        values: { notes: 'typed so far' },
        onSave: async () => true,
      });
    });
    await settle();
    // First load: the spinner once, then the field once.
    expect(mounts).toEqual({ spinner: 1, input: 1 });

    invalidateCustomFieldDefinitions();
    await settle();

    expect(server.reads).toBe(2);
    expect(mounts).toEqual({ spinner: 1, input: 1 });
  });
});
