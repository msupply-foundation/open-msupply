import {
  createComponent,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
  type JSX,
} from 'solid-js';
import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
} from '@/api/graphql';
import { gated } from '@/api/gated';
import { rejectionFrom, type Rejection } from '@/api/rejection';
import { t } from '@/intl';
import { createSaveCoordinator } from '@/plugins/formParticipation';
import { configurationFor } from '@/plugins/registry';
import {
  PluginDataInsert,
  PluginDataList,
  PluginDataUpdate,
} from '@/plugin-sdk/pluginData.generated';
import type {
  ConfigurationEditorProps,
  ConfigurationFormParticipation,
  FormParticipation,
} from '@/plugin-sdk/types';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import {
  CancelButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { PluginSlotOutlet } from '@/ui/elements/plugins/PluginSlotOutlet';
import {
  configurationRead,
  configurationWrite,
  loadConfiguration,
  pickConfigurationRecord,
  type LoadedConfiguration,
} from './configuration';

/*
 * Only the part of form participation the contract gives an editor, so an
 * untyped editor can't register an after-save step this dialog never runs.
 */
const configurationForm = ({
  setValidity,
  saveAttempted,
  onBeforeSave,
}: FormParticipation): ConfigurationFormParticipation => ({
  setValidity,
  saveAttempted,
  onBeforeSave,
});

/*
 * S3 — Configure dialog (spec/plugin-management/ui-surface.md): a plugin's
 * own settings editor over its one installation-wide record. The host owns
 * the record — read, seed, hold the draft, write the whole value on Save —
 * and the editor only edits (plugins sdk-contract § the configuration
 * contribution).
 *
 * Mounted only while open (the list gates it), so each open reads the record
 * afresh and seeds a fresh draft.
 */

export const ConfigurePluginDialog = (props: {
  storeId: string;
  pluginCode: string;
  onClose: () => void;
}) => {
  // Which editor: read once, at open. The registry only changes on a reload,
  // so this is the editor the row offered.
  const configuration = untrack(() => configurationFor(props.pluginCode));

  // First fetched on an interaction (opening the dialog) under the list's
  // already-open boundary, so it is read through `gated` only — never
  // `stored()` — and can never suspend the list (CLAUDE.md anti-default).
  const [stored] = createResource(
    () => configurationRead(props.storeId, props.pluginCode),
    async variables => {
      const result = await graphqlFetch(PluginDataList, variables, {
        returnGraphqlErrors: true,
      });
      return result.kind === 'success'
        ? {
            ok: true as const,
            record: pickConfigurationRecord(result.data.pluginData),
          }
        : { ok: false as const };
    }
  );
  const loaded = () => gated(stored);

  // The draft. Seeded ONCE, when the read lands — never re-seeded, so nothing
  // the read does later can overwrite edits.
  const [seed, setSeed] = createSignal<LoadedConfiguration>();
  const [draft, setDraft] = createSignal<unknown>();
  createEffect(() => {
    const answer = loaded();
    if (!answer?.ok || !configuration || seed()) return;
    const initial = loadConfiguration(
      answer.record,
      configuration.defaultConfig
    );
    setSeed(initial);
    // Function form: a JSON value is never a function, but setDraft(fn) would
    // treat one as an updater.
    setDraft(() => initial.value);
  });

  // The editor threw and the neutral fallback stands in its place. Nothing
  // editable is shown, so nothing is saved: the draft is still the seed, and
  // saving it would store the default — or overwrite an unreadable record
  // with it (OMS-REG-MNG-07.63).
  const [editorFailed, setEditorFailed] = createSignal(false);

  const [saving, setSaving] = createSignal(false);
  const [refusal, setRefusal] = createSignal<Rejection>();

  // The editor's part in Save: its fields' validity and a veto, as an
  // editable slot's (plugins sdk-contract § the configuration contribution).
  const coordinator = createSaveCoordinator();
  // Why the editor held Save back, shown until it reports itself valid again,
  // so the notice can't sit over a form that has been fixed. An invalid field
  // is read live, so fixing one names the field still to fix.
  const [held, setHeld] = createSignal<
    { kind: 'invalid' } | { kind: 'vetoed'; message: string }
  >();
  createEffect(() => {
    if (coordinator.invalidMessage() === undefined) setHeld(undefined);
  });
  const heldMessage = () => {
    const reason = held();
    if (!reason) return undefined;
    return reason.kind === 'vetoed'
      ? reason.message
      : (coordinator.invalidMessage() ?? '');
  };

  const save = async () => {
    const initial = seed();
    if (!initial || saving() || editorFailed()) return;
    setRefusal(undefined);
    setHeld(undefined);
    // Before the check, so the editor's held-back errors show with the notice
    coordinator.markSaveAttempted();
    if (coordinator.invalidMessage() !== undefined)
      return setHeld({ kind: 'invalid' });
    setSaving(true);
    const veto = await coordinator.runBeforeSave();
    if (veto.kind === 'vetoed') {
      setSaving(false);
      return setHeld({ kind: 'vetoed', message: veto.message });
    }
    const write = configurationWrite(
      props.storeId,
      props.pluginCode,
      initial.recordId,
      draft()
    );
    const result =
      write.kind === 'insert'
        ? await graphqlFetch(PluginDataInsert, write.variables, {
            returnGraphqlErrors: true,
          })
        : await graphqlFetch(PluginDataUpdate, write.variables, {
            returnGraphqlErrors: true,
          });
    if (result.kind === 'success') {
      props.onClose();
      return;
    }
    if (result.kind === 'graphqlError') {
      // A Forbidden goes to the permission-denied modal, as every other one.
      if (isForbidden(result.errors))
        reportPermissionDenied(missingPermissions(result.errors));
      else setRefusal(rejectionFrom(result.errors, ''));
    }
    // Edits stay; the busy state is released (OMS-REG-MNG-07.60).
    setSaving(false);
  };

  // One contribution, memoised so its identity — and so the mounted editor —
  // survives every draft change (PluginSlotOutlet guarantee 1).
  const editor = createMemo(() => {
    if (!configuration) return [];
    const key = `${props.pluginCode}.configuration`;
    // Binds `form` beside the outlet's value and onChange. Runs at the
    // editor's own mount, inside the outlet's error boundary, so what it
    // registers is released with the editor.
    const Bound = (
      bound: Omit<ConfigurationEditorProps, 'form'>
    ): JSX.Element =>
      createComponent(configuration.Editor, {
        get value() {
          return bound.value;
        },
        get onChange() {
          return bound.onChange;
        },
        form: configurationForm(coordinator.participationFor(key)),
      });
    return [{ id: key, Component: Bound }];
  });

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!saving()}
      title={t('title.configure-plugin-code', { code: props.pluginCode })}
      // The body is the plugin's, not ours to measure (Dialog › size).
      size="full"
      // Enter in the plugin's own fields must not save its half-typed form.
      enterConfirms={false}
      testId="configure-plugin-dialog"
      // Why the last Save didn't save, in the button row beside Save, which
      // the editor's long body may have scrolled far from. Each Save clears
      // both before it runs, so at most one shows.
      actionsLead={
        <>
          {/* Held back by the editor: its own message says what to fix. */}
          <Show when={heldMessage() !== undefined}>
            <Alert severity="error" testId="configure-plugin-error">
              {[t('error.unable-to-save-plugin-config'), heldMessage()]
                .filter(Boolean)
                .join(': ')}
            </Alert>
          </Show>
          {/* Refused by the server: the step, its reason, and a multi-line
              dump behind the disclosure (ui-standards › controls § action
              feedback). */}
          <Show when={refusal()}>
            {rejection => (
              <Alert severity="error" testId="configure-plugin-error">
                {[t('error.unable-to-save-plugin-config'), rejection().message]
                  .filter(Boolean)
                  .join(': ')}
                <Show when={rejection().detail}>
                  {detail => <ErrorDetails detail={detail()} />}
                </Show>
              </Alert>
            )}
          </Show>
        </>
      }
      actions={
        <>
          <Show when={!saving()}>
            <CancelButton
              data-testid="dialog-button-cancel"
              onClick={props.onClose}
            />
          </Show>
          <Show when={configuration}>
            <DialogSaveButton
              data-testid="dialog-button-save"
              disabled={!seed() || editorFailed()}
              loading={saving()}
              onClick={() => void save()}
            />
          </Show>
        </>
      }
    >
      {/* Until the read lands: the loading spinner. */}
      <Switch fallback={<Spinner center />}>
        <Match when={!configuration}>
          <Alert severity="error" testId="configure-plugin-error">
            {t('error.plugin-not-loaded', { code: props.pluginCode })}
          </Alert>
        </Match>
        <Match when={loaded()?.ok === false}>
          <Alert severity="error" testId="configure-plugin-error">
            {t('error.unable-to-load-data')}
          </Alert>
        </Match>
        <Match when={seed()}>
          <PluginSlotOutlet<Omit<ConfigurationEditorProps, 'form'>>
            contributions={editor()}
            slotProps={() => ({
              value: draft(),
              onChange: next => setDraft(() => next),
            })}
            errorFallback={t('error.plugin-unavailable')}
            onError={() => setEditorFailed(true)}
          />
        </Match>
      </Switch>
    </Dialog>
  );
};
