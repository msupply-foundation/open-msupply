import {
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  type JSX,
} from 'solid-js';
import { t, type LocaleKey } from '../../../intl';
import { TextField } from '../../../ui/elements/inputs/TextField';
import { NumberField } from '../../../ui/elements/inputs/NumberField';
import { Checkbox } from '../../../ui/elements/inputs/Checkbox';
import { ToggleSwitch } from '../../../ui/elements/inputs/ToggleSwitch';
import { RadioGroup } from '../../../ui/elements/inputs/RadioGroup';
import { IconButton } from '../../../ui/elements/buttons/IconButton';
import {
  ColourTagDot,
  ColourTagPicker,
} from '../../../ui/elements/selectors/ColourTag';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../../ui/elements/accordion/Accordion';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { EmptyState } from '../../../ui/elements/feedback/EmptyState';
import { Text } from '../../../ui/elements/typography/Text';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { CloseIcon } from '../../../ui/icons';
import {
  asDispensingScreen,
  createCatalogueView,
  dispensingScreenLabelKey,
  DISPENSING_SCREENS,
} from '@/domain/preferences';
import {
  asBool,
  asColour,
  asNumber,
  asStatusList,
  asWarnParts,
  IMMUTABLE_INVOICE_STATUSES,
  INBOUND_STATUS_OPTIONS,
  groupStorePreferences,
  dispensingScreenChoice,
  dispensingScreenSelection,
  isOverridable,
  OUTBOUND_STATUS_OPTIONS,
  overrideChoice,
  overrideGlobalValue,
  overrideSelection,
  preferenceValue,
  toggleInvoiceStatus,
  type InvoiceStatusOption,
  type PreferenceDraft,
  type StorePreference,
  type StorePreferenceGroup,
  type WarnStocktakeParts,
} from './storeEditorLogic';
import styles from './StorePreferencesPanel.module.css';

/*
 * S5 › the Preferences panel (spec/settings/ui-surface.md § S5): a text filter,
 * then one labelled row per ungrouped store preference in the SERVED order —
 * the server's catalogue order is the display order (contract § The store
 * editor) — then the Procurement and Dispensing groups, each an accordion
 * closed on arrival (SET-05.61, SET-05.78). Each row is label
 * inline-start, control inline-end, on the hairline row rhythm (the module
 * CSS); the two composites — the recent-stocktake group and the
 * invoice-status choice — take a full-width block each. Every control is
 * disabled unless this is a central server and the session holds the
 * central-data permission (OMS-REG-SET-05.36); the filter stays enabled.
 *
 * Controls are written out per kind rather than resolved from a config map
 * (kdd/explicit-composition).
 */
export const StorePreferencesPanel = (props: {
  preferences: StorePreference[];
  draft: PreferenceDraft;
  disabled: boolean;
  /** True while the catalogue read is still in flight — suppresses the
   *  empty state so it never flashes before rows land (as Properties). */
  loading: boolean;
  onStage: (preference: StorePreference, value: unknown) => void;
  /**
   * Show only these preferences, in this order, as plain rows: no filter and
   * no groups. A card on a Configure › Store page (#3326) shows its own few.
   */
  keys?: readonly StorePreference['key'][];
}) => {
  const [filter, setFilter] = createSignal('');
  // The invoice-status guard's refusal (SET-05.38) — shown after a refused
  // uncheck, cleared by the next successful toggle.
  const [statusGuardShown, setStatusGuardShown] = createSignal(false);

  // Each preference's label is its own key under `preference.` — the ported
  // dictionary carries every store key (ui-surface § S5), so the dynamic key
  // is the sanctioned `as LocaleKey` narrowing used app-wide.
  const label = (preference: StorePreference) =>
    t(`preference.${preference.key}` as LocaleKey);

  const groupLabel = (group: StorePreferenceGroup) => t(group.labelKey);

  // The catalogue as shown, and the group's open state: the shared catalogue
  // view (@/domain/preferences), which memoises both so the keyed lists below
  // never remount the accordion item on typing, keeps a group whole while its
  // label or any member matches, holds it open while a filter is active, and
  // starts it closed on arrival (SET-05.35, .61).
  const { catalogue, nothingVisible, accordionProps } = createCatalogueView({
    preferences: () => props.preferences,
    group: groupStorePreferences,
    labelOf: label,
    groupLabelOf: groupLabel,
    filter,
  });

  const value = (preference: StorePreference) =>
    preferenceValue(preference, props.draft);

  const stageStatusToggle = (
    statusPreference: StorePreference,
    current: readonly InvoiceStatusOption[],
    status: InvoiceStatusOption,
    checked: boolean
  ) => {
    const next = toggleInvoiceStatus(current, status, checked);
    setStatusGuardShown(next === null);
    if (next !== null) props.onStage(statusPreference, next);
  };

  // One preference row: the visible label inline-start, the control hugging
  // the inline-end (the control hides its own label — FieldRow contract).
  const Row = (rowProps: { label: string; children: JSX.Element }) => (
    <div class={styles.row}>
      <span class={styles.label}>{rowProps.label}</span>
      {rowProps.children}
    </div>
  );

  // The recent-stocktake composite: ONE preference of three parts, presented
  // as a collapsible group closed by default (SET-05.39). Any part's edit
  // stages the whole three-part value.
  const WarnStocktakeGroup = (groupProps: { preference: StorePreference }) => {
    const parts = () => asWarnParts(value(groupProps.preference));
    const stagePart = (patch: Partial<WarnStocktakeParts>) =>
      props.onStage(groupProps.preference, { ...parts(), ...patch });
    const partLabel = (part: 'enabled' | 'maxAge' | 'minItems') =>
      t(`preference.warnWhenMissingRecentStocktake.${part}` as LocaleKey);
    return (
      <Accordion multiple>
        <AccordionItem value="warn-when-missing-recent-stocktake">
          <AccordionTrigger>{label(groupProps.preference)}</AccordionTrigger>
          <AccordionContent>
            <Stack>
              <Text variant="bodySmall">
                {t('preference.warnWhenMissingRecentStocktake.description')}
              </Text>
              <div class={styles.rows}>
                <Row label={partLabel('enabled')}>
                  <ToggleSwitch
                    label={partLabel('enabled')}
                    hideLabel
                    checked={parts().enabled}
                    disabled={props.disabled}
                    testId="store-preference-warn-stocktake-enabled"
                    onChange={enabled => stagePart({ enabled })}
                  />
                </Row>
                <Row label={partLabel('maxAge')}>
                  <NumberField
                    label={partLabel('maxAge')}
                    hideLabel
                    width="compact"
                    value={parts().maxAge}
                    decimalLimit={0}
                    disabled={props.disabled || !parts().enabled}
                    data-testid="store-preference-warn-stocktake-max-age"
                    emptyValue={0}
                    onChange={maxAge => stagePart({ maxAge: maxAge ?? 0 })}
                  />
                </Row>
                <Row label={partLabel('minItems')}>
                  <NumberField
                    label={partLabel('minItems')}
                    hideLabel
                    width="compact"
                    value={parts().minItems}
                    decimalLimit={0}
                    disabled={props.disabled || !parts().enabled}
                    data-testid="store-preference-warn-stocktake-min-items"
                    emptyValue={0}
                    onChange={minItems =>
                      stagePart({ minItems: minItems ?? 0 })
                    }
                  />
                </Row>
              </div>
            </Stack>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    );
  };

  const StatusGroup = (groupProps: {
    preference: StorePreference;
    heading: string;
    /** Distinguishes the two groups' testids (NEW appears in both). */
    idPrefix: string;
    options: readonly InvoiceStatusOption[];
    current: InvoiceStatusOption[];
  }) => (
    <Stack gap="sm">
      <Text variant="subtitle">{groupProps.heading}</Text>
      <div class={styles.statusGrid}>
        <For each={groupProps.options}>
          {status => (
            <Checkbox
              label={t(`status.${status.toLowerCase()}` as LocaleKey)}
              checked={groupProps.current.includes(status)}
              disabled={
                props.disabled || IMMUTABLE_INVOICE_STATUSES.includes(status)
              }
              testId={`store-preference-invoice-status-${groupProps.idPrefix}-${status.toLowerCase()}`}
              onChange={checked =>
                stageStatusToggle(
                  groupProps.preference,
                  groupProps.current,
                  status,
                  checked
                )
              }
            />
          )}
        </For>
      </div>
    </Stack>
  );

  /*
   * A global preference this store may override: a THREE-way choice, not a
   * toggle (SET-05.59). "Global" is both the state a store starts in and the
   * only way back out of an override — a toggle can say "off" but never
   * "whatever the global value happens to be", which is why a store that had
   * merely been toggled could never return to following global.
   *
   * All three values sit on the surface (a segmented RadioGroup) rather than
   * behind a select: opening a popup to read three words costs more than the
   * width they take. The row's own label names the preference, so the group
   * is named by it rather than repeating it as a legend.
   */
  const OverrideRow = (overrideProps: { preference: StorePreference }) => {
    const preference = () => overrideProps.preference;
    return (
      <Row label={label(preference())}>
        <RadioGroup
          label={label(preference())}
          hideLabel
          appearance="segmented"
          value={overrideChoice(value(preference()))}
          disabled={props.disabled}
          options={[
            {
              value: 'global',
              label: t('label.preference-global-value', {
                value: overrideGlobalValue(preference())
                  ? t('label.on')
                  : t('label.off'),
              }),
              testId: `store-preference-${preference().key}-global`,
            },
            {
              value: 'on',
              label: t('label.on'),
              testId: `store-preference-${preference().key}-on`,
            },
            {
              value: 'off',
              label: t('label.off'),
              testId: `store-preference-${preference().key}-off`,
            },
          ]}
          onChange={next =>
            props.onStage(preference(), overrideSelection(next))
          }
        />
      </Row>
    );
  };

  /*
   * The dispensing screen's override (SET-05.79): the same three-way choice,
   * but the store pins a screen, Standard or Simple, rather than on or off.
   */
  const DispensingScreenRow = (rowProps: { preference: StorePreference }) => {
    const preference = () => rowProps.preference;
    return (
      <Row label={label(preference())}>
        <RadioGroup
          label={label(preference())}
          hideLabel
          appearance="segmented"
          value={dispensingScreenChoice(value(preference()))}
          disabled={props.disabled}
          options={[
            {
              value: 'global',
              label: t('label.preference-global-value', {
                value: t(
                  dispensingScreenLabelKey(
                    asDispensingScreen(preference().storeOverride?.globalValue)
                  )
                ),
              }),
              testId: `store-preference-${preference().key}-global`,
            },
            ...DISPENSING_SCREENS.map(screen => ({
              value: screen,
              label: t(dispensingScreenLabelKey(screen)),
              testId: `store-preference-${preference().key}-${screen.toLowerCase()}`,
            })),
          ]}
          onChange={next =>
            props.onStage(preference(), dispensingScreenSelection(next))
          }
        />
      </Row>
    );
  };

  // One catalogue row, control by kind — shared by the ungrouped list and the
  // group members so both render identically (kdd/explicit-composition: each
  // kind is its own written-out branch).
  const PreferenceRow = (rowProps: { preference: StorePreference }) => {
    const preference = () => rowProps.preference;
    return (
      <Switch>
        {/* An overridable global preference comes FIRST, whatever its kind:
            two states can't express the three a store has (SET-05.59). */}
        <Match
          when={
            isOverridable(preference()) &&
            preference().valueType === 'DISPENSING_SCREEN'
          }
        >
          <DispensingScreenRow preference={preference()} />
        </Match>
        <Match when={isOverridable(preference())}>
          <OverrideRow preference={preference()} />
        </Match>
        <Match when={preference().valueType === 'BOOLEAN'}>
          <Row label={label(preference())}>
            <ToggleSwitch
              label={label(preference())}
              hideLabel
              checked={asBool(value(preference()))}
              disabled={props.disabled}
              testId={`store-preference-${preference().key}`}
              onChange={checked => props.onStage(preference(), checked)}
            />
          </Row>
        </Match>
        <Match
          when={
            preference().valueType === 'INTEGER' ||
            preference().valueType === 'FLOAT'
          }
        >
          <Row label={label(preference())}>
            <NumberField
              label={label(preference())}
              hideLabel
              width="compact"
              value={asNumber(value(preference()))}
              // A whole number stays whole; a fractional threshold
              // gets two places, as the reference app.
              decimalLimit={preference().valueType === 'FLOAT' ? 2 : 0}
              disabled={props.disabled}
              data-testid={`store-preference-${preference().key}`}
              // The wire has no "unset" — a cleared field stages the
              // kind's zero (rules § The store editor › Preferences).
              emptyValue={0}
              onChange={next => props.onStage(preference(), next ?? 0)}
            />
          </Row>
        </Match>
        <Match when={preference().valueType === 'COLOUR'}>
          <Row label={label(preference())}>
            <Show
              when={!props.disabled}
              fallback={
                <ColourTagDot colour={asColour(value(preference())) || null} />
              }
            >
              <ColourTagPicker
                colour={asColour(value(preference())) || null}
                label={label(preference())}
                variant="field"
                allowCustom
                onSelect={colour => props.onStage(preference(), colour)}
                // Reset stages the kind's zero — "no colour" (SET-05.40).
                onReset={() => props.onStage(preference(), '')}
              />
            </Show>
          </Row>
        </Match>
        <Match
          when={
            preference().valueType === 'WARN_WHEN_MISSING_RECENT_STOCKTAKE_DATA'
          }
        >
          <div class={styles.block}>
            <WarnStocktakeGroup preference={preference()} />
          </div>
        </Match>
        <Match when={preference().valueType === 'MULTI_CHOICE'}>
          {/* The invoice-status choice: two labelled groups over ONE
                      stored set; bookends immutable; the Delivered/Received
                      pair can never both be off (SET-05.38). */}
          <div class={styles.block}>
            <Stack gap="sm">
              <span class={styles.label}>{label(preference())}</span>
              <StatusGroup
                preference={preference()}
                heading={`${t('label.outbound-shipment')} / ${t('supplier-return')}`}
                idPrefix="outbound"
                options={OUTBOUND_STATUS_OPTIONS}
                current={asStatusList(value(preference()))}
              />
              <StatusGroup
                preference={preference()}
                heading={`${t('label.inbound-shipment')} / ${t('customer-return')}`}
                idPrefix="inbound"
                options={INBOUND_STATUS_OPTIONS}
                current={asStatusList(value(preference()))}
              />
              <Show when={statusGuardShown()}>
                <Alert
                  severity="error"
                  testId="store-preference-invoice-status-error"
                >
                  {t(
                    'error.invoice-status-inbound-requires-delivered-or-received'
                  )}
                </Alert>
              </Show>
            </Stack>
          </div>
        </Match>
      </Switch>
    );
  };

  // A card's own few rows (`keys`), in the card's order.
  const shownForKeys = createMemo(() =>
    (props.keys ?? []).flatMap(key =>
      props.preferences.filter(preference => preference.key === key)
    )
  );

  return (
    <Show
      when={!props.keys}
      fallback={
        <div class={styles.rows}>
          <For each={shownForKeys()}>
            {preference => <PreferenceRow preference={preference} />}
          </For>
        </div>
      }
    >
      <Stack>
        <TextField
          label={t('label.filter-preferences')}
          hideLabel
          value={filter()}
          onInput={event => setFilter(event.currentTarget.value)}
          data-testid="store-preferences-filter"
          endAction={
            <Show when={filter() !== ''}>
              <IconButton
                icon={<CloseIcon />}
                label={t('label.clear-filter')}
                size="small"
                onClick={() => setFilter('')}
              />
            </Show>
          }
        />
        <Show
          when={!nothingVisible()}
          fallback={
            <Show when={!props.loading}>
              <EmptyState
                message={t('error.no-results')}
                data-testid="store-preferences-empty"
              />
            </Show>
          }
        >
          <div class={styles.rows}>
            <For each={catalogue().ungrouped}>
              {preference => <PreferenceRow preference={preference} />}
            </For>
          </div>
          {/* The Procurement and Dispensing groups, closed on arrival; members
            keep catalogue order (SET-05.61, SET-05.78). Held
            open while a filter is active; nothing renders when the filter
            leaves no group. */}
          <Show when={catalogue().groups.length > 0}>
            <Accordion multiple {...accordionProps}>
              <For each={catalogue().groups}>
                {group => (
                  <AccordionItem value={group.id}>
                    <AccordionTrigger>{groupLabel(group)}</AccordionTrigger>
                    <AccordionContent>
                      <div class={styles.rows}>
                        <For each={group.members}>
                          {preference => (
                            <PreferenceRow preference={preference} />
                          )}
                        </For>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                )}
              </For>
            </Accordion>
          </Show>
        </Show>
      </Stack>
    </Show>
  );
};
