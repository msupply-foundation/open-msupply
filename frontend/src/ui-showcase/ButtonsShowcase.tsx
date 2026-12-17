import { createSignal, Show } from 'solid-js';
import { MemoryRouter, Route } from '@solidjs/router';
import { CardGrid } from '../ui/layout/CardGrid/CardGrid';
import { Stack } from '../ui/layout/Stack/Stack';
import { DashboardCard } from '../ui/elements/dashboard/DashboardCard';
import { Button } from '../ui/elements/buttons/Button';
import { Alert } from '../ui/elements/feedback/Alert';
import { CheckboxButton } from '../ui/elements/buttons/CheckboxButton';
import { IconButton } from '../ui/elements/buttons/IconButton';
import { SplitButton } from '../ui/elements/buttons/SplitButton';
import { MenuButton } from '../ui/elements/buttons/MenuButton';
import { DisclosureToggle } from '../ui/elements/buttons/DisclosureToggle';
import { InlineLinkButton } from '../ui/elements/buttons/InlineLinkButton';
import { LinkButton } from '../ui/elements/buttons/LinkButton';
import { NumberField } from '../ui/elements/inputs/NumberField';
import {
  OkButton,
  CancelButton,
  SaveButton,
  DialogSaveButton,
  SaveAndNextButton,
} from '../ui/elements/buttons/StandardButtons';
import { CopyToClipboardButton } from '../ui/elements/buttons/CopyToClipboardButton';
import {
  PlusCircleIcon,
  DownloadIcon,
  SaveIcon,
  TrashIcon,
  CopyIcon,
  SettingsIcon,
  MaximiseIcon,
  UploadIcon,
  CatalogueIcon,
  ExternalLinkIcon,
} from '../ui/icons';
import { Text } from '../ui/elements/typography/Text';
import { Lead, Note, Row, SectionTOC } from './common';
import type { PageMetadata } from './metadata';
import styles from './ButtonsShowcase.module.css';

const EXPORT_OPTIONS = [
  { value: 'csv', label: 'Export CSV' },
  { value: 'excel', label: 'Export Excel' },
];

// The header-cluster shape the narrow collapse is for (a detail page's Add).
const ADD_OPTIONS = [
  { value: 'item', label: 'Add item' },
  { value: 'master-list', label: 'Add from master list' },
];

const ADD_OPTIONS_BLOCKED = [
  { value: 'item', label: 'Add item' },
  {
    value: 'master-list',
    label: 'Add from master list',
    disabled: true,
    disabledReason: 'Only a new shipment can take a master list.',
  },
];

const STATUS_OPTIONS = [
  { value: 'allocated', label: 'Confirm Allocated' },
  { value: 'picked', label: 'Confirm Picked' },
  { value: 'shipped', label: 'Confirm Shipped' },
];

export const buttonsMetadata: PageMetadata = {
  id: 'buttons',
  title: 'Buttons',
  searchTerms: ['action', 'click', 'cta'],
  items: [
    {
      id: 'buttons-standard',
      title: 'Standard buttons',
      searchTerms: ['ok', 'save', 'cancel', 'preset', 'pre-composed'],
    },
    {
      id: 'buttons-copy',
      title: 'Copy to clipboard',
      searchTerms: ['copy', 'clipboard', 'json', 'record action'],
    },
    {
      id: 'buttons-variants',
      title: 'Variants',
      searchTerms: ['primary', 'secondary', 'ghost', 'danger', 'tone'],
    },
    {
      id: 'buttons-sizes-states',
      title: 'Sizes, states & collapsing',
      searchTerms: [
        'size',
        'small',
        'disabled',
        'disabledReason',
        'reason',
        'loading',
        'collapsible',
      ],
    },
    {
      id: 'buttons-icon',
      title: 'Icon button',
      searchTerms: ['icon', 'glyph', 'icon-only'],
    },
    {
      id: 'buttons-split',
      title: 'Split buttons',
      searchTerms: ['split', 'menu', 'dropdown', 'caret'],
    },
    {
      id: 'buttons-split-feedback',
      title: 'Split button — busy & outcome',
      searchTerms: [
        'loading',
        'spinner',
        'busy',
        'success',
        'failed',
        'action feedback',
      ],
    },
    {
      id: 'buttons-menu',
      title: 'Menu button',
      searchTerms: ['menu', 'dropdown', 'choices', 'add items'],
    },
    {
      id: 'buttons-checkbox',
      title: 'Checkbox button',
      searchTerms: ['checkbox', 'toggle', 'pill'],
    },
    {
      id: 'buttons-disclosure',
      title: 'Disclosure toggle',
      searchTerms: ['disclosure', 'advanced options', 'chevron', 'expand'],
    },
    {
      id: 'buttons-inline-link',
      title: 'Inline link button',
      searchTerms: [
        'inline',
        'link',
        'text',
        'underline',
        'sentence',
        'focus',
        'busy',
        'download',
      ],
    },
    {
      id: 'buttons-external-link',
      title: 'Link button to another site',
      searchTerms: ['external', 'link', 'new tab', 'another site', 'website'],
    },
  ],
};

export const ButtonsShowcase = () => {
  const [lastExport, setLastExport] = createSignal<string | null>(null);
  const [lastMenuPick, setLastMenuPick] = createSignal<string | null>(null);
  const [pendingStatus, setPendingStatus] = createSignal('allocated');
  const [confirmedStatus, setConfirmedStatus] = createSignal<string | null>(
    null
  );
  const [onHold, setOnHold] = createSignal(false);
  const [showAdvanced, setShowAdvanced] = createSignal(false);
  const [lastStandard, setLastStandard] = createSignal<string | null>(null);
  let batchSize: HTMLInputElement | undefined;
  const [linkBusy, setLinkBusy] = createSignal(false);

  // Demo of the busy → outcome cycle: CSV "succeeds", Excel "fails", each
  // after a beat so the spinner is visible.
  const [demoBusy, setDemoBusy] = createSignal(false);
  const [demoOutcome, setDemoOutcome] = createSignal<'done' | 'failed'>();
  const runDemoExport = (format: string) => {
    if (demoBusy()) return;
    setDemoBusy(true);
    setTimeout(() => {
      setDemoBusy(false);
      setDemoOutcome(format === 'excel' ? 'failed' : 'done');
      setTimeout(() => setDemoOutcome(undefined), 2000);
    }, 1200);
  };

  return (
    <Stack gap="lg">
      <SectionTOC page={buttonsMetadata} />
      <CardGrid minColumnWidth="32rem" maxColumnWidth="40rem">
        <DashboardCard
          id="buttons-standard"
          title="Standard buttons — pre-composed for common actions"
        >
          <Lead>
            The handful of actions that recur in nearly every dialog and form,
            wrapped once so you don't re-decide the tone or label each time:{' '}
            <code>&lt;OkButton&gt;</code>, <code>&lt;CancelButton&gt;</code>,{' '}
            <code>&lt;SaveButton&gt;</code>,{' '}
            <code>&lt;DialogSaveButton&gt;</code>, and{' '}
            <code>&lt;SaveAndNextButton&gt;</code>. Each fixes its own{' '}
            <strong>variant + label</strong> (labels come from the shared intl
            catalog, so they translate); everything else a <code>Button</code>{' '}
            takes — <code>onClick</code>, <code>disabled</code>,{' '}
            <code>loading</code>, <code>size</code> — passes through. Reach for
            these first; drop to the raw variants below only when you need a
            different label or tone. <code>Save</code> carries an icon and{' '}
            <strong>collapses to icon-only on phones</strong> — resize below
            600px to see it; <code>DialogSaveButton</code>/
            <code>SaveAndNextButton</code> are the icon-less dialog-footer forms
            (ui-standards › controls § dialogs). There is deliberately no{' '}
            <code>CloseButton</code>: a detail screen is left by navigating up
            (the breadcrumb's parent crumb), not by a footer dismiss — D103
            retired the action-footer close, and <code>Cancel</code> is the
            dialog one.
          </Lead>
          <Row>
            <OkButton onClick={() => setLastStandard('OK')} />
            <CancelButton onClick={() => setLastStandard('Cancel')} />
            <SaveButton onClick={() => setLastStandard('Save')} />
            <DialogSaveButton
              onClick={() => setLastStandard('Save (dialog footer)')}
            />
            <SaveAndNextButton onClick={() => setLastStandard('Save & next')} />
          </Row>
          <Note>
            <Show
              when={lastStandard()}
              fallback="Click one of the standard buttons…"
            >
              {value => (
                <>
                  You clicked <strong>{value()}</strong>.
                </>
              )}
            </Show>
          </Note>
        </DashboardCard>

        <DashboardCard
          id="buttons-copy"
          title="Copy to clipboard — the record action"
        >
          <Lead>
            The one implementation of ui-standards › controls § copy to
            clipboard, used by every detail side panel that offers the action.
            You pass <code>load</code> — a supplier of the{' '}
            <strong>whole record</strong> (a node the screen already holds, or
            its own unpaginated fetch where the row table is server-paged) — and
            the button owns the rest: indented JSON, the clipboard write, and
            the outcome reported <strong>in place</strong> (the label and icon
            swap to <em>Copied</em> or <em>Copy failed</em> for a moment,
            announced via <code>aria-live</code>) — never a toast. Copy is a{' '}
            <strong>read</strong>, so it takes no status or permission gate.
          </Lead>
          <Row>
            <CopyToClipboardButton
              load={() => ({
                invoiceNumber: 12,
                status: 'NEW',
                lines: [{ itemName: 'Amoxicillin 500mg', numberOfPacks: 4 }],
              })}
            />
            {/* A supplier that refuses, to show the failure report in place. */}
            <CopyToClipboardButton
              load={() => Promise.reject(new Error('demo failure'))}
            />
          </Row>
          <Note>
            The second button's supplier throws — the copy reports{' '}
            <em>Copy failed</em> in the same slot rather than silently doing
            nothing.
          </Note>
        </DashboardCard>

        <DashboardCard id="buttons-variants" title="Primary — the main action">
          <Lead>
            The default action button (<code>variant="primary"</code>): plain{' '}
            <code>&lt;button&gt;</code> + CSS, no component library. Flat, a{' '}
            <strong>solid action-blue fill</strong> (ui-standards) — the single
            most important action on a page or dialog. Most views have{' '}
            <strong>one</strong>. Hover darkens and lifts it slightly. Press one
            to see the click <strong>ripple</strong> — the single spot we use JS
            for interaction (it needs the pointer coordinates). Tab to one for
            the focus ring. Variants are named semantically — never after a
            colour — the palette lives only in the tokens.
          </Lead>
          <Row>
            <Button icon={<PlusCircleIcon />}>New shipment</Button>
            <Button>Save changes</Button>
            <Button icon={<PlusCircleIcon />} disabled>
              Disabled
            </Button>
          </Row>
        </DashboardCard>

        <DashboardCard title="Secondary — supporting actions">
          <Lead>
            <code>variant="secondary"</code>: an <strong>outlined</strong>{' '}
            button for actions that sit alongside a primary — Print, Export,
            Cancel, Edit. A hairline edge at rest; hover recolours the edge and
            label to the action tone. Use when there's a primary present;
            promote it to primary if it's the only action.
          </Lead>
          <Row>
            <Button variant="secondary" icon={<SaveIcon />}>
              Print
            </Button>
            <Button variant="secondary" icon={<DownloadIcon />}>
              Export
            </Button>
            <Button variant="secondary">Cancel</Button>
            <Button variant="secondary" disabled>
              Disabled
            </Button>
          </Row>
        </DashboardCard>

        <DashboardCard title="Ghost — low-priority & inline">
          <Lead>
            <code>variant="ghost"</code>: text only, in the{' '}
            <strong>action-blue</strong> tone (ui-standards — ghost shares
            primary's blue), with a faint tint on hover. Its home is inline
            table actions, overflow menus, and dialogs where space is tight —
            anywhere a bordered button would be too heavy. Avoid it as the only
            action on a view (users may not read it as interactive).
          </Lead>
          <Row>
            <Button variant="ghost">View details</Button>
            <Button variant="ghost" icon={<CopyIcon />}>
              Duplicate
            </Button>
            <Button variant="ghost" size="small">
              Edit
            </Button>
            <Button variant="ghost" disabled>
              Disabled
            </Button>
          </Row>
          <Note>
            The <strong>Edit</strong> button here is the{' '}
            <code>size="small"</code> variant (the dense/inline size) — the
            others are the default medium.
          </Note>
        </DashboardCard>

        <DashboardCard title="Danger — the high-caution action">
          <Lead>
            <code>variant="danger"</code>: a filled{' '}
            <strong>brand-orange</strong> tone for actions to be careful with —
            Delete, Remove, Void. It's a "stop and think" accent, <em>not</em> a
            hard error-red (it reuses the brand tone, matching the standard's
            own CSS). Never adjacent to a primary without a spacer. It's the{' '}
            <strong>one orange-toned variant</strong> — so the only one whose
            focus ring is orange rather than the app-wide blue.
          </Lead>
          <Row>
            <Button variant="danger" icon={<TrashIcon />}>
              Delete shipment
            </Button>
            <Button variant="danger" disabled>
              Disabled
            </Button>
          </Row>
        </DashboardCard>

        <DashboardCard id="buttons-sizes-states" title="Sizes">
          <Lead>
            Two sizes (ui-standards #btn-sizes): <code>medium</code> (default,
            36px) for page and toolbar actions, <code>size="small"</code> (28px)
            for dense tables and compact panels. At tablet widths (≤1023px)
            medium grows to the 48px touch target automatically — resize the
            window to see it; small is the deliberate exception.
          </Lead>
          <Row>
            <Button icon={<SaveIcon />}>Medium</Button>
            <Button size="small" icon={<SaveIcon />}>
              Small
            </Button>
          </Row>
        </DashboardCard>

        <DashboardCard title="States">
          <Lead>
            The interaction states (ui-standards #btn-states).{' '}
            <strong>Hover</strong> any button to see it darken/lift;{' '}
            <strong>tab</strong> to one for the real focus ring. The{' '}
            <em>Focus</em> swatch below is shown statically for reference.{' '}
            <code>loading</code> swaps the icon for a spinner and blocks
            re-firing while staying at full opacity (busy, not disabled);{' '}
            <code>disabled</code> dims to 38% but stays visible.
          </Lead>
          <Row>
            <Button>Default</Button>
            <Button class={styles.focusDemo}>Focus</Button>
            <Button loading>Saving…</Button>
            <Button disabled>Disabled</Button>
          </Row>
        </DashboardCard>

        <DashboardCard title="Disabled, saying why (disabledReason)">
          <Lead>
            A block the user can lift (a permission, a selection, a status)
            carries its reason in <code>disabledReason</code>, never{' '}
            <code>title</code>, which a touch screen, a keyboard and Chromium's
            disabled buttons never show (kdd/disabled-reason).{' '}
            <strong>Tap, click, tab to or hover</strong> one: it looks disabled
            but stays focusable, and shows its reason instead of acting. A split
            button's reason sits on its main half; a disabled menu option shows
            its reason under its label — open the caret on the last one.
          </Lead>
          <Row>
            <Button
              variant="secondary"
              disabled
              disabledReason="Dispense or clear the list first, then edit."
            >
              Edit
            </Button>
            <Button
              variant="danger"
              icon={<TrashIcon />}
              disabled
              disabledReason="You don't have permission to delete this."
            >
              Delete
            </Button>
            <IconButton
              icon={<CopyIcon />}
              label="Make a copy"
              bordered
              disabled
              disabledReason="Select a single shipment to make a copy."
            />
            <SplitButton
              icon={<PlusCircleIcon />}
              options={ADD_OPTIONS}
              menuLabel="Add options"
              disabled
              disabledReason="This requisition can't be edited."
              onAction={() => undefined}
            />
            <SplitButton
              variant="secondary"
              icon={<PlusCircleIcon />}
              options={ADD_OPTIONS_BLOCKED}
              menuLabel="Add options"
              onAction={() => undefined}
            />
          </Row>
        </DashboardCard>

        <DashboardCard title="Collapsible — icon-only on phones">
          <Lead>
            Opt-in with <code>collapsible</code> (ui-standards #btn-icons): at
            phone widths (&lt;600px) the button sheds its label down to just the
            icon, to save toolbar space.{' '}
            <strong>Resize the window below 600px</strong> to see the first two
            collapse; the third (no <code>collapsible</code>) keeps its label.
            Only use it on buttons with an <code>icon</code>; the label stays as
            the accessible name. Default is off app-wide — one constant flips it
            later.
          </Lead>
          <Row>
            <Button collapsible icon={<PlusCircleIcon />}>
              New shipment
            </Button>
            <Button collapsible variant="secondary" icon={<DownloadIcon />}>
              Export
            </Button>
            <Button icon={<SaveIcon />}>Save changes</Button>
          </Row>
          <Lead>
            <code>collapsible="narrow"</code> collapses over the whole
            narrow-viewport range (≤1023px) instead — for a page header whose
            action cluster would otherwise wrap onto a row of its own on a
            tablet, where a row of height costs more than the labels are worth.
            A tablet hovers, so pass <code>title</code> as well, and keep the
            icons in one cluster distinguishable.{' '}
            <strong>Resize below 1024px</strong> to see this pair collapse while
            the row above keeps its labels.
          </Lead>
          <Row>
            <Button
              collapsible="narrow"
              title="New shipment"
              icon={<PlusCircleIcon />}
            >
              New shipment
            </Button>
            <Button
              collapsible="narrow"
              title="Export"
              variant="secondary"
              icon={<DownloadIcon />}
            >
              Export
            </Button>
          </Row>
        </DashboardCard>

        <DashboardCard
          id="buttons-icon"
          title="Icon button — the icon IS the button"
        >
          <Lead>
            A compact icon-only control (<code>&lt;IconButton&gt;</code>) for
            table toolbar controls, table row actions and panel actions — where
            a full labelled pill is too big. Plain <code>&lt;button&gt;</code> +
            CSS; since there's no visible text a <code>label</code> is required
            (drives aria-label + hover title). <code>bordered</code> gives an
            outlined box (reads as a button in a row);{' '}
            <code>variant="danger"</code> tones a destructive action;{' '}
            <code>size</code> is <code>small</code> for dense rows,{' '}
            <code>small-field</code> for a button that lines up with small
            fields in a row (a small field's height, and its touch height on a
            touch screen), and <code>large</code> for a control pressed over and
            over at arm's length — the size that squares with a default field
            beside it, as a stepper's buttons do. Tab for the focus ring.
          </Lead>
          <Row>
            {/* Bare (toolbar-style) */}
            <IconButton icon={<SettingsIcon />} label="Column settings" />
            <IconButton icon={<MaximiseIcon />} label="Full screen" />
            {/* Bordered row actions */}
            <IconButton
              bordered
              size="small"
              icon={<CopyIcon />}
              label="Duplicate"
            />
            <IconButton
              bordered
              size="small"
              variant="danger"
              icon={<TrashIcon />}
              label="Delete"
            />
            {/* Small field — squared with a small field beside it */}
            <IconButton
              bordered
              size="small-field"
              icon={<CopyIcon />}
              label="Copy"
            />
            {/* Large — a stepper's button, squared with a default field */}
            <IconButton
              bordered
              size="large"
              icon={<SaveIcon />}
              label="Save"
            />
            {/* Bordered medium + disabled */}
            <IconButton bordered icon={<SaveIcon />} label="Save" />
            <IconButton
              bordered
              icon={<TrashIcon />}
              label="Delete"
              variant="danger"
              disabled
            />
          </Row>
        </DashboardCard>

        <DashboardCard id="buttons-split" title="Split button">
          <Lead>
            A primary action glued to a dropdown caret — no "split button"
            primitive exists, so we compose a plain <code>&lt;button&gt;</code>
            (runs the selected action) with a Kobalte <code>
              DropdownMenu
            </code>{' '}
            (the caret's menu buys the focus/keyboard/ARIA contract). Picking a
            format selects it <em>and</em> runs it, like the app's export
            selector. Each half ripples and lights up independently. Same flat
            language as <code>&lt;Button&gt;</code>, shown here in both{' '}
            <code>primary</code> (filled) and <code>secondary</code> (outlined)
            — the variant is independent of the pick-behaviour.
          </Lead>
          <Row>
            <SplitButton
              icon={<DownloadIcon />}
              options={EXPORT_OPTIONS}
              menuLabel="Export options"
              onAction={value => setLastExport(value)}
            />
            <SplitButton
              variant="secondary"
              icon={<DownloadIcon />}
              options={EXPORT_OPTIONS}
              menuLabel="Export options"
              onAction={value => setLastExport(value)}
            />
          </Row>
          <Note>
            <Show
              when={lastExport()}
              fallback="Click the button or pick a format…"
            >
              {value => (
                <>
                  Last export ran as <strong>{value().toUpperCase()}</strong>.
                </>
              )}
            </Show>
          </Note>
          <Lead>
            It takes <code>&lt;Button&gt;</code>'s <code>collapsible</code> too,
            with the same two tiers — the MAIN half sheds its label, while the
            caret keeps a menu that still spells every option out. No{' '}
            <code>title</code> to pass: the hidden label is the tooltip.{' '}
            <strong>Resize below 1024px</strong> to see this pair collapse while
            the one above keeps its labels.
          </Lead>
          <Row>
            <SplitButton
              collapsible="narrow"
              icon={<PlusCircleIcon />}
              options={ADD_OPTIONS}
              menuLabel="Add options"
              onAction={() => undefined}
            />
            <SplitButton
              collapsible="narrow"
              variant="secondary"
              icon={<DownloadIcon />}
              options={EXPORT_OPTIONS}
              menuLabel="Export options"
              onAction={value => setLastExport(value)}
            />
          </Row>
        </DashboardCard>

        <DashboardCard title="Split button — select-then-confirm (menuSelectsOnly)">
          <Lead>
            The other split-button contract (the app's status-change button): a
            menu pick only <em>re-targets</em> the main action — the label
            updates, nothing runs until the main half is clicked. Pass{' '}
            <code>menuSelectsOnly</code> +<code>onValueChange</code>; the
            default (pick = run) stays for export-style menus. Again in both{' '}
            <code>primary</code> and <code>secondary</code> — the tone is
            independent of the behaviour.
          </Lead>
          <Row>
            <SplitButton
              icon={<SaveIcon />}
              options={STATUS_OPTIONS}
              value={pendingStatus()}
              menuSelectsOnly
              onValueChange={setPendingStatus}
              menuLabel="Change status"
              onAction={value => setConfirmedStatus(value)}
            />
            <SplitButton
              variant="secondary"
              icon={<SaveIcon />}
              options={STATUS_OPTIONS}
              value={pendingStatus()}
              menuSelectsOnly
              onValueChange={setPendingStatus}
              menuLabel="Change status"
              onAction={value => setConfirmedStatus(value)}
            />
          </Row>
          <Note>
            <Show
              when={confirmedStatus()}
              fallback="Pick a status from the caret — it only re-targets; the main button confirms."
            >
              {value => (
                <>
                  Confirmed <strong>{value().toUpperCase()}</strong>.
                </>
              )}
            </Show>
          </Note>
        </DashboardCard>

        <DashboardCard
          id="buttons-split-feedback"
          title="Split button — busy & outcome (loading / mainLabel)"
        >
          <Lead>
            An async split action reports IN PLACE, never as a toast (
            <code>spec/ui-standards/controls.md</code> § action feedback).{' '}
            <code>loading</code> swaps the main half's icon for a spinner and
            makes <em>both</em> halves inert, so the action can't re-fire from
            either; <code>mainLabel</code> then briefly overrides the main
            half's label with the outcome — the menu entries keep their own
            labels throughout. The main half is <code>aria-live="polite"</code>,
            so the swap is announced. Try both: CSV succeeds, Excel fails.{' '}
            <code>domain/reportFiles/ListExportAction</code> is the real
            consumer — it pairs the failure flash with a dialog carrying the
            message, so a failed export is diagnosable rather than a dead click.
          </Lead>
          <Row>
            <SplitButton
              icon={
                demoOutcome() === 'done' ? (
                  <SaveIcon />
                ) : demoOutcome() === 'failed' ? (
                  <TrashIcon />
                ) : (
                  <DownloadIcon />
                )
              }
              options={EXPORT_OPTIONS}
              menuLabel="Export options"
              loading={demoBusy()}
              mainLabel={
                demoOutcome() === 'done'
                  ? 'Exported'
                  : demoOutcome() === 'failed'
                    ? 'Export failed'
                    : undefined
              }
              onAction={runDemoExport}
            />
            <SplitButton
              variant="secondary"
              icon={<DownloadIcon />}
              options={EXPORT_OPTIONS}
              menuLabel="Export options"
              loading={demoBusy()}
              mainLabel={
                demoOutcome() === 'done'
                  ? 'Exported'
                  : demoOutcome() === 'failed'
                    ? 'Export failed'
                    : undefined
              }
              onAction={runDemoExport}
            />
          </Row>
          <Note>
            <Show
              when={demoBusy()}
              fallback="Click the main half (succeeds) or pick Excel from the caret (fails)."
            >
              Working… both halves are inert until it settles.
            </Show>
          </Note>
        </DashboardCard>

        <DashboardCard id="buttons-menu" title="Menu button">
          <Lead>
            One button whose menu names every way in, none of them the button's
            own action — for choices equally likely, where a split button would
            hide all but one behind its caret. The library{' '}
            <code>&lt;Button&gt;</code> is the trigger of a Kobalte{' '}
            <code>DropdownMenu</code>; the menu is the split button's.
          </Lead>
          <Row>
            <MenuButton
              label="Add items"
              icon={<PlusCircleIcon />}
              options={[
                {
                  value: 'spreadsheet',
                  label: 'From a spreadsheet',
                  icon: <UploadIcon />,
                },
                {
                  value: 'master-list',
                  label: 'From a master list',
                  icon: <CatalogueIcon />,
                },
                {
                  value: 'one',
                  label: 'One at a time',
                  icon: <PlusCircleIcon />,
                },
              ]}
              onSelect={value => setLastMenuPick(value)}
            />
            <Text variant="bodySmall" id="showcase-menu-disabled-reason">
              To add items, return the tender to Planning from the Source tab.
            </Text>
            <MenuButton
              label="Add items"
              icon={<PlusCircleIcon />}
              options={[]}
              onSelect={() => undefined}
              disabled
              disabledReason="Items are locked once the tender is confirmed."
              describedBy="showcase-menu-disabled-reason"
            />
          </Row>
          <Note>
            Last pick: {lastMenuPick() ?? '—'}. Disabled, the reason is text
            beside the button, which names it with <code>describedBy</code>, and{' '}
            <code>disabledReason</code> shows on press: never only a tooltip,
            which hover alone reveals (controls › buttons).
          </Note>
        </DashboardCard>

        <DashboardCard
          id="buttons-checkbox"
          title="Checkbox button — a pill that IS a checkbox"
        >
          <Lead>
            A <code>&lt;label&gt;</code> pill wrapping a visually-hidden{' '}
            <strong>
              native <code>&lt;input type="checkbox"&gt;</code>
            </strong>{' '}
            — semantics, Space toggling, and the e2e contract's{' '}
            <code>input[type=checkbox]</code> hook come free; the focus ring is
            drawn on the pill via <code>:has()</code>. The caller owns{' '}
            <code>checked</code>. Disabled renders dimmed, never hidden.
          </Lead>
          <Row>
            <CheckboxButton checked={onHold()} onChange={setOnHold}>
              Hold
            </CheckboxButton>
            <CheckboxButton checked disabled onChange={() => {}}>
              Hold (disabled)
            </CheckboxButton>
          </Row>
          <Note>The shipment is {onHold() ? 'on hold' : 'not on hold'}.</Note>
        </DashboardCard>

        <DashboardCard
          id="buttons-disclosure"
          title="Disclosure toggle — a form's advanced options"
        >
          <Lead>
            A ghost <code>&lt;Button&gt;</code> whose chevron rotates to the
            state it will move to — the accordion convention, so a disclosure
            inside a form reads like a collapsible section around one. It
            carries <code>aria-expanded</code> and <code>aria-controls</code>{' '}
            but owns neither the state nor the revealed region: the caller keeps
            those, which is the line against <code>Accordion</code>. Live in the
            initialisation form and Synchronisation settings, both hiding the
            optional sync batch size.
          </Lead>
          <Row>
            <DisclosureToggle
              expanded={showAdvanced()}
              controls="showcase-advanced"
              onClick={() => setShowAdvanced(previous => !previous)}
            >
              {showAdvanced()
                ? 'Hide advanced options'
                : 'Show advanced options'}
            </DisclosureToggle>
          </Row>
          <Show when={showAdvanced()}>
            <div id="showcase-advanced">
              <NumberField label="Sync batch size" min={1} />
            </div>
          </Show>
        </DashboardCard>

        <DashboardCard
          id="buttons-inline-link"
          title="Inline link button — words in a sentence that act"
        >
          <Lead>
            A <code>role="button"</code> span drawn as the sentence's own text,
            underlined in its colour, so it wraps with the sentence: a notice
            naming a missing field, where pressing the name puts the cursor in
            it. It goes nowhere, so it is a button, not a link —{' '}
            <code>RecordLink</code> and <code>LinkButton</code> go to another
            screen. Live in a tender page's "To confirm" notice. With{' '}
            <code>tone="action"</code> it is the action blue's readable shade
            instead, for an action that ends or starts a sentence, such as a
            success alert's <strong>Dismiss</strong>, or the tender Items page's{' '}
            <strong>Download the template</strong>, which saves a file. Given an{' '}
            <code>href</code> it is the router's link instead, drawn the same
            way, for words in a notice that go to another page: the tender's
            Review and confirm window lists each gap as one, opening its tab.
          </Lead>
          <Lead>
            <code>busy</code> is for an action that keeps running after the
            press, such as a download being handed over: a small ring before the
            words (<code>Spinner</code>, decorative, at the text's size), a
            progress cursor, and <code>aria-busy</code> with{' '}
            <code>aria-disabled</code>, so a second press does nothing until it
            ends. Press the link below to see it for two seconds.
          </Lead>
          <p>
            <InlineLinkButton
              tone="action"
              busy={linkBusy()}
              testId="showcase-inline-link-busy"
              onClick={() => {
                setLinkBusy(true);
                setTimeout(() => setLinkBusy(false), 2000);
              }}
            >
              Download the template
            </InlineLinkButton>
            . Or drop the filled-in file anywhere on this page.
          </p>
          <p>
            To confirm, fill in:{' '}
            <InlineLinkButton
              onClick={() => batchSize?.focus()}
              testId="showcase-inline-link"
            >
              Batch size
            </InlineLinkButton>
            .
          </p>
          <NumberField
            label="Batch size"
            min={1}
            ref={el => (batchSize = el)}
          />
          {/* MemoryRouter: the link is the router's <A>, which needs a router
              context to render; here it resolves but goes nowhere. */}
          <MemoryRouter>
            <Route
              path="*"
              component={() => (
                <Alert severity="warning">
                  Fix this before confirming:{' '}
                  <InlineLinkButton href="/demo?tab=plan">
                    Plan: Incoterm not filled in
                  </InlineLinkButton>
                </Alert>
              )}
            />
          </MemoryRouter>
          <Alert severity="success">
            <strong>Tender confirmed.</strong> Plan and Items are now locked.{' '}
            <InlineLinkButton tone="action" onClick={() => undefined}>
              Dismiss
            </InlineLinkButton>
          </Alert>
        </DashboardCard>
        <DashboardCard
          id="buttons-external-link"
          title="Link button to another site — opens in a new tab"
        >
          <Lead>
            <code>LinkButton external</code> is a plain <code>&lt;a&gt;</code>{' '}
            to a page on another site, opening in a new tab with no opener or
            referrer, outside the router, so the app stays where it is. With{' '}
            <code>ExternalLinkIcon</code>, an arrow out of a box, so it reads as
            leaving the app. Live on a tender's Source tab once it is on Health
            Supply Hub.
          </Lead>
          <Row>
            <LinkButton
              external
              href="https://example.org/tenders/1"
              variant="ghost"
              size="small"
              icon={<ExternalLinkIcon />}
              data-testid="showcase-external-link"
            >
              Open on Health Supply Hub
            </LinkButton>
          </Row>
        </DashboardCard>
      </CardGrid>
    </Stack>
  );
};
