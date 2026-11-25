import { createUniqueId, For, Show, type JSX } from 'solid-js';
import { displayVolume, t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { ChevronRightIcon } from '@/ui/icons';
import { createAction } from '@/ui/utils/keyActions';
import { ALT_S } from '@/ui/utils/shortcuts';
import { variantVolumePerPack, type VariantPackaging } from './itemVariant';
import styles from './ItemVariantChoiceDialog.module.css';

// "Is this stock one of these variants?" (#225): the prompt a line editor puts
// up when stock of an item with variants is being entered — the first batch of
// an item new to the document, and each "Add batch" after it. It exists to
// draw attention to the variants, which an inline field alone hid. Each
// variant is a card listing what a user can match against the stock in their
// hands; clicking one hands it back for the editor to apply (its own
// chooseVariant: manufacturer and volume per pack). Not wanting one is a
// positive action, "No, enter values manually", in place of a Cancel — users
// read the old React panel's Cancel and its first "Enter values manually" card
// as backing out. Escape still closes it, as a dismiss rather than a choice —
// but only when it opened straight from a click ("Add batch"). Chrome withholds
// Escape from a modal shown once a fetch lands (after an item pick), so there
// the corner close is the way to dismiss it.
//
// The variants come from the caller, which already fetched them for its Item
// variant field. A card reads only the fields below, so the stocktake and
// inbound editors' query and the new-stock modal's both fit.

export interface VariantChoice {
  id: string;
  name: string;
  manufacturer?: { name: string } | null;
  locationType?: { name: string } | null;
  vvmType?: string | null;
  packagingVariants: readonly VariantPackaging[];
}

export interface ItemVariantChoiceDialogProps<V extends VariantChoice> {
  open: boolean;
  /** The item the variants belong to, named in a chip under the title. */
  itemName: string;
  variants: readonly V[];
  /**
   * The pack size the stock is being entered at — a card's volume per pack is
   * its packaging level at this size, the volume choosing it would fill in.
   */
  packSize: number | null | undefined;
  onChoose: (variant: V) => void;
  /** "No, enter values manually": carry on without a variant. */
  onManual: () => void;
  /** Escape or the corner close: back out, choosing neither. */
  onClose: () => void;
}

export const ItemVariantChoiceDialog = <V extends VariantChoice>(
  props: ItemVariantChoiceDialogProps<V>
): JSX.Element => {
  // Alt+S is the editor underneath's Save. This dialog has no Save, so the
  // binding would fall through to it and save (and close) the editor with the
  // question unanswered. Swallowed while open: the last registered binding
  // wins, and this one is registered after the editor's.
  createAction({
    unlisted: true,
    shortcut: ALT_S,
    run: () => undefined,
    disabled: () => !props.open,
  });
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      closeButton
      width="prose"
      // Enter would otherwise press the footer's only button; a card is the
      // answer this asks for.
      enterConfirms={false}
      testId="item-variant-choice-dialog"
      title={t('heading.is-this-stock-one-of-these-variants')}
      // Spans, not a div: Dialog renders the description inside a <p>.
      description={
        <span class={styles.intro}>
          <span>{t('messages.choosing-a-variant-fills')}</span>
          <span class={styles.itemChip} data-testid="item-variant-choice-item">
            {props.itemName}
          </span>
        </span>
      }
      actionsLead={
        <span class={styles.noneOfThese}>{t('label.none-of-these')}</span>
      }
      actions={
        <Button
          variant="secondary"
          data-testid="item-variant-choice-manual"
          onClick={() => props.onManual()}
        >
          {t('button.enter-values-manually')}
        </Button>
      }
    >
      <ul class={styles.list}>
        <For each={props.variants}>
          {variant => (
            <li>
              <VariantCard
                variant={variant}
                packSize={props.packSize}
                onClick={() => props.onChoose(variant)}
              />
            </li>
          )}
        </For>
      </ul>
    </Dialog>
  );
};

const VariantCard = (props: {
  variant: VariantChoice;
  packSize: number | null | undefined;
  onClick: () => void;
}): JSX.Element => {
  const volume = () =>
    variantVolumePerPack(props.variant.packagingVariants, props.packSize);
  // The button is named by the variant and described by its facts, so a
  // screen reader announces the name first rather than the card's whole text.
  const id = createUniqueId();
  return (
    <button
      type="button"
      class={styles.card}
      data-testid={`item-variant-choice-${props.variant.id}`}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-facts`}
      onClick={() => props.onClick()}
    >
      {/* Spans throughout: a button holds phrasing content only. */}
      <span class={styles.cardText}>
        <span id={`${id}-name`} class={styles.name}>
          {props.variant.name}
        </span>
        <span id={`${id}-facts`} class={styles.facts}>
          <Fact
            label={t('label.manufacturer')}
            value={props.variant.manufacturer?.name}
          />
          <Fact
            label={t('label.volume-per-pack')}
            value={(() => {
              const v = volume();
              return v === undefined ? undefined : displayVolume(v).text;
            })()}
          />
          <Fact
            label={t('label.cold-storage')}
            value={props.variant.locationType?.name}
          />
          <Fact label={t('label.vvm-type')} value={props.variant.vvmType} />
        </span>
      </span>
      <ChevronRightIcon class={styles.arrow} aria-hidden="true" />
    </button>
  );
};

// One label/value pair on a card, left out when the variant has no value for
// it — a card lists what there is to match on, not a form of blanks.
const Fact = (props: {
  label: string;
  value: string | null | undefined;
}): JSX.Element => (
  <Show when={props.value}>
    {value => (
      <span class={styles.fact}>
        <span class={styles.factLabel}>{props.label}</span>
        <span>{value()}</span>
      </span>
    )}
  </Show>
);
