import { createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { formatNumber } from '@/intl/formatNumber';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextField } from '@/ui/elements/inputs/TextField';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import { EditIcon } from '@/ui/icons';
import { ActiveStatusBadge, ActiveToggle } from '../shared/ActiveStatus';
import { UpdateCentralMasterList } from './masterLists.generated';
import {
  canSaveMasterList,
  draftFromMasterList,
  hasChanges,
  updateInput,
  updateMasterListOutcome,
  type MasterList,
  type MasterListDraft,
  type MasterListField,
} from './masterListEditor';
import { createFieldErrors } from './fieldErrors';

/*
 * A master list's Details, edited in place: Edit turns the panel's facts into
 * fields, Save sends what changed (Cancel drops it). A rule the server names
 * shows beside its field, or in the panel's banner for one about the whole
 * list. A program's list says its program is managed elsewhere; its own
 * fields here are still edited.
 */
export const MasterListDetailsCard = (props: {
  storeId: string;
  list: MasterList;
  /** A change was saved: the page reloads the list. */
  onSaved: () => void;
}) => {
  // The draft while editing; undefined while showing the facts.
  const [draft, setDraft] = createSignal<MasterListDraft | undefined>();
  const [saving, setSaving] = createSignal(false);
  const errors = createFieldErrors<MasterListField>();

  const startEdit = () => {
    errors.clear();
    setDraft(draftFromMasterList(props.list));
  };
  const cancel = () => {
    errors.clear();
    setDraft(undefined);
  };
  const update = (patch: Partial<MasterListDraft>) => {
    const current = draft();
    if (!current) return;
    setDraft({ ...current, ...patch });
    for (const field of Object.keys(patch)) errors.clear(field);
  };

  const save = async () => {
    const current = draft();
    if (!current || saving() || !canSaveMasterList(current)) return;
    const input = updateInput(props.list, current);
    if (!hasChanges(input)) {
      setDraft(undefined);
      return;
    }
    setSaving(true);
    errors.clear();
    const saved = errors.show(
      updateMasterListOutcome(
        await graphqlFetch(UpdateCentralMasterList, {
          storeId: props.storeId,
          input,
        })
      )
    );
    setSaving(false);
    if (saved) {
      setDraft(undefined);
      props.onSaved();
    }
  };

  const discountText = (discount: number | null) =>
    discount === null ? undefined : `${formatNumber(discount)}%`;

  return (
    <DetailCard
      title={t('heading.details')}
      surface="panel"
      testId="master-list-details-card"
      actions={
        <Show when={!draft()}>
          <Button
            variant="secondary"
            size="small"
            icon={<EditIcon />}
            data-testid="master-list-details-edit"
            onClick={startEdit}
          >
            {t('button.edit')}
          </Button>
        </Show>
      }
    >
      <Show when={props.list.isProgram}>
        <Alert severity="info" testId="master-list-program-note">
          {t('configure.master-lists.program-note')}
        </Alert>
      </Show>
      <Show
        when={draft()}
        fallback={
          <PropertyList columns={2}>
            <Property label={t('label.name')}>
              <span dir="auto">{props.list.name}</span>
            </Property>
            <Property label={t('label.code')}>
              <Show when={props.list.code} fallback={<Unset />}>
                {props.list.code}
              </Show>
            </Property>
            <Property label={t('label.description')}>
              <Show when={props.list.description} fallback={<Unset />}>
                <span dir="auto">{props.list.description}</span>
              </Show>
            </Property>
            <Property label={t('label.status')}>
              <ActiveStatusBadge isActive={props.list.isActive} />
            </Property>
            <Property label={t('configure.master-lists.default-price-list')}>
              {props.list.isDefaultPriceList ? t('common.yes') : t('common.no')}
            </Property>
            <Property label={t('label.discount-percentage')}>
              <Show
                when={discountText(props.list.discountPercentage)}
                fallback={<Unset />}
              >
                {text => text()}
              </Show>
            </Property>
          </PropertyList>
        }
      >
        {current => (
          <>
            <PropertyList editing>
              <Property label={t('label.name')}>
                <TextField
                  label={t('label.name')}
                  hideLabel
                  required
                  width="full"
                  data-testid="master-list-name-input"
                  errorTestId="master-list-name-error"
                  disabled={saving()}
                  value={current().name}
                  error={errors.errorOn('name')}
                  onInput={e => update({ name: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.code')}>
                <TextField
                  label={t('label.code')}
                  hideLabel
                  width="full"
                  data-testid="master-list-code-input"
                  errorTestId="master-list-code-error"
                  disabled={saving()}
                  value={current().code}
                  error={errors.errorOn('code')}
                  onInput={e => update({ code: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.description')}>
                <TextField
                  label={t('label.description')}
                  hideLabel
                  width="full"
                  data-testid="master-list-description-input"
                  disabled={saving()}
                  value={current().description}
                  error={errors.errorOn('description')}
                  onInput={e => update({ description: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('configure.master-lists.default-price-list')}>
                <Checkbox
                  label={t('configure.master-lists.default-price-list-help')}
                  testId="master-list-default-price-list"
                  disabled={saving()}
                  checked={current().isDefaultPriceList}
                  error={errors.errorOn('isDefaultPriceList')}
                  onChange={isDefaultPriceList =>
                    update({ isDefaultPriceList })
                  }
                />
              </Property>
              <Property label={t('label.discount-percentage')}>
                <NumberField
                  label={t('label.discount-percentage')}
                  hideLabel
                  data-testid="master-list-discount-input"
                  errorTestId="master-list-discount-error"
                  disabled={saving()}
                  min={0}
                  max={100}
                  decimalLimit={2}
                  value={current().discountPercentage}
                  error={errors.errorOn('discountPercentage')}
                  onChange={discountPercentage =>
                    update({ discountPercentage })
                  }
                />
              </Property>
            </PropertyList>
            <ActiveToggle
              testId="master-list-active-toggle"
              disabled={saving()}
              checked={current().isActive}
              onChange={isActive => update({ isActive })}
              help={t('configure.master-lists.inactive-help')}
            />
            <Show when={errors.errorOn('form')}>
              {message => (
                <Alert severity="error" testId="master-list-details-error">
                  {message()}
                </Alert>
              )}
            </Show>
            <PanelActions>
              <Button
                variant="secondary"
                data-testid="master-list-details-cancel"
                disabled={saving()}
                onClick={cancel}
              >
                {t('button.cancel')}
              </Button>
              <Button
                data-testid="master-list-details-save"
                loading={saving()}
                disabled={!canSaveMasterList(current())}
                onClick={() => void save()}
              >
                {t('button.save')}
              </Button>
            </PanelActions>
          </>
        )}
      </Show>
    </DetailCard>
  );
};
