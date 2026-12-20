import { createSignal, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { UpdateCentralMasterListLine } from './masterLists.generated';
import {
  updateLineOutcome,
  updateLinePriceInput,
  type LineField,
  type MasterListLine,
} from './masterListContents';
import { createFieldErrors } from './fieldErrors';

/*
 * A line's price per unit — the one thing about a line that changes (another
 * item is a remove and an add). Empty is no price. Saved when the user
 * confirms; a negative price shows its message beside the field.
 */
export const LinePriceDialog = (props: {
  storeId: string;
  line: MasterListLine;
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: mounted only while open.
  const [price, setPrice] = createSignal<number | undefined>(
    untrack(() => props.line.pricePerUnit ?? undefined)
  );
  const [saving, setSaving] = createSignal(false);
  const errors = createFieldErrors<LineField>();

  const save = async () => {
    if (saving()) return;
    const input = updateLinePriceInput(props.line, price());
    if (!input) {
      props.onClose();
      return;
    }
    setSaving(true);
    errors.clear();
    const saved = errors.show(
      updateLineOutcome(
        await graphqlFetch(UpdateCentralMasterListLine, {
          storeId: props.storeId,
          input,
        })
      ),
      // The dialog's only field is the price.
      field => (field === 'price' ? 'price' : 'form')
    );
    setSaving(false);
    if (saved) props.onSaved();
  };

  return (
    <RecordEditDialog
      title={t('configure.master-lists.edit-price', {
        item: props.line.itemName,
      })}
      testId="master-list-line-price-modal"
      saving={saving()}
      canSave
      error={errors.errorOn('form')}
      errorTestId="master-list-line-price-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('configure.master-lists.price-per-unit')}>
        <NumberField
          label={t('configure.master-lists.price-per-unit')}
          hideLabel
          data-testid="master-list-line-price-input"
          errorTestId="master-list-line-price-error"
          disabled={saving()}
          decimalLimit={2}
          value={price()}
          error={errors.errorOn('price')}
          onChange={value => {
            setPrice(value);
            errors.clear('price');
          }}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
