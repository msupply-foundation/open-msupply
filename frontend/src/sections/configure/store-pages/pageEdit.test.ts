import { createRoot, createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createPageEdit, type SectionEditor } from './pageEdit';

/** A section with a draft of one value, saving as `outcome` says. */
const fakeSection = (
  options: {
    editable?: boolean;
    outcome?: boolean;
    valid?: boolean;
    loading?: boolean;
  } = {}
) => {
  const [draft, setDraft] = createSignal<string>();
  const [loading, setLoading] = createSignal(options.loading ?? false);
  const saves: string[] = [];
  const section: SectionEditor = {
    open: () => setDraft('saved'),
    close: () => setDraft(undefined),
    changed: () => draft() !== undefined && draft() !== 'saved',
    valid: () => options.valid ?? true,
    save: async () => {
      saves.push(draft() ?? '');
      if (options.outcome === false) return false;
      setDraft(undefined);
      return true;
    },
    loading,
    editable: () => !loading() && (options.editable ?? true),
  };
  return { section, draft, setDraft, saves, setLoading };
};

const inRoot = <T>(run: () => T): T => createRoot(() => run());

describe('one Edit for a whole store page', () => {
  it('Edit opens every section the user may change, and only those', () =>
    inRoot(() => {
      const edit = createPageEdit();
      const one = fakeSection();
      const locked = fakeSection({ editable: false });
      edit.setSections([one.section, locked.section]);
      expect(edit.canEdit()).toBe(true);
      edit.edit();
      expect(edit.editing()).toBe(true);
      expect(one.draft()).toBe('saved');
      expect(locked.draft()).toBeUndefined();
    }));

  it('offers no Edit when nothing on the page can be changed', () =>
    inRoot(() => {
      const edit = createPageEdit();
      edit.setSections([fakeSection({ editable: false }).section]);
      expect(edit.canEdit()).toBe(false);
    }));

  it('holds Edit until every section has loaded, so Edit opens them all', () =>
    inRoot(() => {
      const edit = createPageEdit();
      const loaded = fakeSection();
      const slow = fakeSection({ loading: true });
      edit.setSections([loaded.section, slow.section]);
      expect(edit.canEdit()).toBe(false);
      slow.setLoading(false);
      expect(edit.canEdit()).toBe(true);
      edit.edit();
      expect(loaded.draft()).toBe('saved');
      expect(slow.draft()).toBe('saved');
    }));

  it('a section whose read failed does not hold the rest of the page', () =>
    inRoot(() => {
      const edit = createPageEdit();
      const loaded = fakeSection();
      // Finished loading with nothing read, so nothing in it to change.
      const unread = fakeSection({ loading: true, editable: false });
      edit.setSections([loaded.section, unread.section]);
      unread.setLoading(false);
      expect(edit.canEdit()).toBe(true);
    }));

  it('offers Save once a section changed, and not while one breaks a rule', () =>
    inRoot(() => {
      const edit = createPageEdit();
      const one = fakeSection();
      const invalid = fakeSection({ valid: false });
      edit.setSections([one.section]);
      edit.edit();
      expect(edit.canSave()).toBe(false);
      one.setDraft('changed');
      expect(edit.canSave()).toBe(true);
      edit.setSections([one.section, invalid.section]);
      edit.edit();
      one.setDraft('changed');
      expect(edit.canSave()).toBe(false);
    }));

  it('Save saves only the sections that changed, then closes the page', async () => {
    const { edit, changed, unchanged } = inRoot(() => {
      const edit = createPageEdit();
      const changed = fakeSection();
      const unchanged = fakeSection();
      edit.setSections([changed.section, unchanged.section]);
      edit.edit();
      changed.setDraft('changed');
      return { edit, changed, unchanged };
    });
    await edit.save();
    expect(changed.saves).toEqual(['changed']);
    expect(unchanged.saves).toEqual([]);
    expect(edit.editing()).toBe(false);
    expect(unchanged.draft()).toBeUndefined();
  });

  it('a failed save keeps the page open: the failed section keeps its draft, a saved one reopens', async () => {
    const { edit, saved, failed } = inRoot(() => {
      const edit = createPageEdit();
      const saved = fakeSection();
      const failed = fakeSection({ outcome: false });
      edit.setSections([saved.section, failed.section]);
      edit.edit();
      saved.setDraft('changed');
      failed.setDraft('refused');
      return { edit, saved, failed };
    });
    await edit.save();
    expect(edit.editing()).toBe(true);
    expect(edit.saving()).toBe(false);
    expect(failed.draft()).toBe('refused');
    expect(saved.draft()).toBe('saved');
  });

  it('Cancel closes every section and drops the changes', () =>
    inRoot(() => {
      const edit = createPageEdit();
      const one = fakeSection();
      edit.setSections([one.section]);
      edit.edit();
      one.setDraft('changed');
      edit.cancel();
      expect(edit.editing()).toBe(false);
      expect(one.draft()).toBeUndefined();
    }));

  it("another store's sections start the page closed", () =>
    inRoot(() => {
      const edit = createPageEdit();
      edit.setSections([fakeSection().section]);
      edit.edit();
      edit.setSections([fakeSection().section]);
      expect(edit.editing()).toBe(false);
    }));
});
