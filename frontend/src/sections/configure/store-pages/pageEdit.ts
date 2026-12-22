import { batch, createSignal } from 'solid-js';

/*
 * One Edit for a whole Configure › Store page: Edit at the top opens every
 * section on the page, Save saves each section that changed, Cancel closes
 * them all. Each section keeps its own draft, save and error; the page only
 * opens, saves and closes them, by calling each one directly.
 *
 * A save that fails leaves the page open: the failed section keeps its draft
 * and shows its error, and a section that did save opens again on what it
 * saved, so the page stays in one state.
 */

/** One section of the page, as the page's Edit, Save and Cancel drive it. */
export interface SectionEditor {
  /** Opens a draft of the saved values. */
  open: () => void;
  /** Drops the draft. */
  close: () => void;
  /** The draft changes something, and so has something to save. */
  changed: () => boolean;
  /** The draft breaks no rule the section checks before sending it (a store
   *  needs a name): the page's Save waits until every section's does. */
  valid: () => boolean;
  /** Saves the draft; true when it saved (and so closed). */
  save: () => Promise<boolean>;
  /** Its saved values are still being read. False once the read ends, even
   *  if it failed: the rest of the page can still be edited. */
  loading: () => boolean;
  /** Loaded, and something in it the user may change. */
  editable: () => boolean;
}

export interface PageEdit {
  editing: () => boolean;
  saving: () => boolean;
  /** Every section has finished loading, and something on the page can be
   *  edited. Edit waits for them all: it opens only the sections loaded when
   *  it is pressed, so one still loading would stay closed. */
  canEdit: () => boolean;
  /** Something on the page changed and all of it can be sent: Save is
   *  offered. */
  canSave: () => boolean;
  /** The page's sections, named by the page itself each time it shows a
   *  store: a store's page starts closed. */
  setSections: (sections: SectionEditor[]) => void;
  edit: () => void;
  cancel: () => void;
  save: () => Promise<void>;
}

export const createPageEdit = (): PageEdit => {
  const [sections, setSections] = createSignal<SectionEditor[]>([]);
  const [editing, setEditing] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const editable = () => sections().filter(section => section.editable());

  return {
    editing,
    saving,
    canEdit: () =>
      !sections().some(section => section.loading()) && editable().length > 0,
    canSave: () =>
      sections().some(section => section.changed()) &&
      sections().every(section => section.valid()),
    setSections: list =>
      batch(() => {
        setSections(list);
        setEditing(false);
      }),
    edit: () =>
      batch(() => {
        for (const section of editable()) section.open();
        setEditing(true);
      }),
    cancel: () =>
      batch(() => {
        for (const section of sections()) section.close();
        setEditing(false);
      }),
    save: async () => {
      if (saving()) return;
      setSaving(true);
      const saved: SectionEditor[] = [];
      let failed = false;
      // One at a time: sections of one store can share a record (its
      // preferences), and a failure is then reported against the section
      // that made it.
      for (const section of sections()) {
        if (!section.changed()) continue;
        if (await section.save()) saved.push(section);
        else failed = true;
      }
      batch(() => {
        setSaving(false);
        if (failed) {
          for (const section of saved) section.open();
        } else {
          for (const section of sections()) section.close();
          setEditing(false);
        }
      });
    },
  };
};
