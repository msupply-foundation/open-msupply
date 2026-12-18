import { createMemo, createSignal, For, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { formatNumber, t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
import { Select } from '@/ui/elements/selectors/Select';
import { Table } from '@/ui/elements/table/Table';
import { Text } from '@/ui/elements/typography/Text';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  SetCentralNameVisibility,
  UpdateCentralName,
  type CentralNameCurrencyOptionsResult,
  type CentralNameStoresResult,
} from './customersSuppliers.generated';
import {
  canSaveDetails,
  changesSomething,
  contactDraft,
  contactUpdate,
  detailsDraft,
  detailsUpdate,
  EDITABLE_TYPES,
  hasRole,
  NAME_ROLES,
  ROLE_LABEL_KEYS,
  rolesOf,
  storesMatching,
  termsDraft,
  termsUpdate,
  TYPE_LABEL_KEYS,
  updateNameOutcome,
  visibilityInput,
  visibilityOutcome,
  withRole,
  withStore,
  type NameRecord,
  type NameType,
  type StoreOption,
} from './nameEditor';
import { createCardEditor, NameCard } from './NameCard';
import { storeGeneralPath } from '../store-pages/storeQuery';

/*
 * The cards of a name's record page (NameRecordPage.tsx), one per group of
 * fields. Each card is its own small editor: Edit seeds a draft from the saved
 * name, Save sends only what changed on that card, and the page re-reads the
 * name once it is saved.
 */

type Currency =
  CentralNameCurrencyOptionsResult['centralServer']['currency']['currencies']['nodes'][number];
type Join =
  CentralNameStoresResult['centralServer']['name']['nameStores']['nodes'][number];

interface CardProps {
  storeId: string;
  name: NameRecord;
  onSaved: () => void;
}

/** A saved text value, or the muted "Not set". */
const TextValue = (props: { value: string | null }) => (
  <Show when={props.value} fallback={<Unset />}>
    {props.value}
  </Show>
);

const yesNo = (value: boolean) => (value ? t('common.yes') : t('common.no'));

// ── Details ────────────────────────────────────────────────────────────────

export const DetailsCard = (props: CardProps) => {
  const card = createCardEditor({
    fields: ['name', 'code', 'type'] as const,
    start: () => detailsDraft(props.name),
    save: async draft => {
      const input = detailsUpdate(props.name, draft);
      if (!changesSomething(input)) return undefined;
      return updateNameOutcome(
        await graphqlFetch(UpdateCentralName, { storeId: props.storeId, input })
      );
    },
    onSaved: () => props.onSaved(),
  });
  const draft = () => card.draft() ?? detailsDraft(props.name);
  const typeOptions = () =>
    EDITABLE_TYPES.map(type => ({
      value: type,
      label: t(TYPE_LABEL_KEYS[type]),
    }));
  const isType = (value: string): value is NameType =>
    EDITABLE_TYPES.some(type => type === value);

  return (
    <NameCard
      title={t('heading.details')}
      testId="name-details-card"
      editing={card.editing()}
      saving={card.saving()}
      canSave={canSaveDetails(props.name, draft())}
      error={card.errorOn('form')}
      onEdit={card.begin}
      onCancel={card.cancel}
      onSave={() => void card.save()}
    >
      <Show when={props.name.isStore && props.name.storeId}>
        {storeId => (
          <Alert severity="info" testId="name-is-store-notice">
            <Stack gap="sm">
              <span>{t('configure.customers-suppliers.is-store-notice')}</span>
              <span>
                <LinkButton
                  variant="secondary"
                  size="small"
                  href={`/${props.storeId}/${storeGeneralPath(storeId(), props.storeId)}`}
                  data-testid="name-open-store-link"
                >
                  {t('configure.customers-suppliers.open-store')}
                </LinkButton>
              </span>
            </Stack>
          </Alert>
        )}
      </Show>
      <Show
        when={card.editing()}
        fallback={
          <PropertyList columns={2}>
            <Property label={t('label.name')} testId="name-details-name">
              {props.name.name}
            </Property>
            <Property label={t('label.code')} testId="name-details-code">
              {props.name.code}
            </Property>
            <Property label={t('label.type')} testId="name-details-type">
              {t(TYPE_LABEL_KEYS[props.name.type])}
            </Property>
            <Property
              label={t('configure.customers-suppliers.roles')}
              testId="name-details-roles"
            >
              <Show
                when={rolesOf(props.name).length > 0}
                fallback={
                  <Unset>{t('configure.customers-suppliers.no-roles')}</Unset>
                }
              >
                {rolesOf(props.name)
                  .map(role => t(ROLE_LABEL_KEYS[role]))
                  .join(', ')}
              </Show>
            </Property>
            <Property label={t('label.on-hold')} testId="name-details-on-hold">
              {yesNo(props.name.onHold)}
            </Property>
            <Property label={t('label.comment')} testId="name-details-comment">
              <TextValue value={props.name.comment} />
            </Property>
          </PropertyList>
        }
      >
        <PropertyList editing>
          <Property label={t('label.name')}>
            <Show
              when={!props.name.isStore}
              fallback={
                <span data-testid="name-name-readonly">{props.name.name}</span>
              }
            >
              <TextField
                label={t('label.name')}
                hideLabel
                required
                width="full"
                data-testid="name-name-input"
                errorTestId="name-name-error"
                disabled={card.saving()}
                value={draft().name}
                error={card.errorOn('name')}
                onInput={e => card.update({ name: e.currentTarget.value })}
              />
            </Show>
          </Property>
          <Property label={t('label.code')}>
            <Show
              when={!props.name.isStore}
              fallback={
                <span data-testid="name-code-readonly">{props.name.code}</span>
              }
            >
              <TextField
                label={t('label.code')}
                hideLabel
                required
                width="short"
                data-testid="name-code-input"
                errorTestId="name-code-error"
                disabled={card.saving()}
                value={draft().code}
                error={card.errorOn('code')}
                onInput={e => card.update({ code: e.currentTarget.value })}
              />
            </Show>
          </Property>
          <Property label={t('label.type')}>
            <Show
              when={!props.name.isStore}
              fallback={
                <span data-testid="name-type-readonly">
                  {t(TYPE_LABEL_KEYS[props.name.type])}
                </span>
              }
            >
              <Select
                label={t('label.type')}
                hideLabel
                width="short"
                testId="name-type-select"
                disabled={card.saving()}
                options={typeOptions()}
                value={draft().type}
                error={card.errorOn('type')}
                onValueChange={value => {
                  if (isType(value)) card.update({ type: value });
                }}
              />
            </Show>
          </Property>
          <Property label={t('configure.customers-suppliers.roles')}>
            <HStack gap="md" wrap>
              <For each={NAME_ROLES}>
                {role => (
                  <Checkbox
                    label={t(ROLE_LABEL_KEYS[role])}
                    testId={`name-role-${role}`}
                    disabled={card.saving()}
                    checked={draft().roles.includes(role)}
                    onChange={on =>
                      card.update({ roles: withRole(draft().roles, role, on) })
                    }
                  />
                )}
              </For>
            </HStack>
          </Property>
          <Property label={t('label.on-hold')}>
            <ToggleSwitch
              label={t('label.on-hold')}
              hideLabel
              testId="name-on-hold-toggle"
              disabled={card.saving()}
              checked={draft().onHold}
              onChange={onHold => card.update({ onHold })}
            />
          </Property>
          <Property label={t('label.comment')}>
            <TextArea
              label={t('label.comment')}
              hideLabel
              width="full"
              rows={2}
              data-testid="name-comment-input"
              disabled={card.saving()}
              value={draft().comment}
              onInput={e => card.update({ comment: e.currentTarget.value })}
            />
          </Property>
        </PropertyList>
      </Show>
    </NameCard>
  );
};

// ── Contact & location ─────────────────────────────────────────────────────

export const ContactCard = (props: CardProps) => {
  const card = createCardEditor({
    fields: [] as const,
    start: () => contactDraft(props.name),
    save: async draft => {
      const input = contactUpdate(props.name, draft);
      if (!changesSomething(input)) return undefined;
      return updateNameOutcome(
        await graphqlFetch(UpdateCentralName, { storeId: props.storeId, input })
      );
    },
    onSaved: () => props.onSaved(),
  });
  const draft = () => card.draft() ?? contactDraft(props.name);

  return (
    <NameCard
      title={t('configure.customers-suppliers.contact-card')}
      testId="name-contact-card"
      editing={card.editing()}
      saving={card.saving()}
      error={card.errorOn('form')}
      onEdit={card.begin}
      onCancel={card.cancel}
      onSave={() => void card.save()}
    >
      <Show
        when={card.editing()}
        fallback={
          <PropertyList columns={2}>
            <Property
              label={t('name.detail.address1')}
              testId="name-contact-address1"
            >
              <TextValue value={props.name.address1} />
            </Property>
            <Property
              label={t('name.detail.address2')}
              testId="name-contact-address2"
            >
              <TextValue value={props.name.address2} />
            </Property>
            <Property label={t('label.country')} testId="name-contact-country">
              <TextValue value={props.name.country} />
            </Property>
            <Property label={t('label.phone')} testId="name-contact-phone">
              <TextValue value={props.name.phone} />
            </Property>
            <Property label={t('label.email')} testId="name-contact-email">
              <TextValue value={props.name.email} />
            </Property>
            <Property label={t('label.website')} testId="name-contact-website">
              <TextValue value={props.name.website} />
            </Property>
          </PropertyList>
        }
      >
        <PropertyList editing>
          <Property label={t('name.detail.address1')}>
            <TextField
              label={t('name.detail.address1')}
              hideLabel
              width="full"
              data-testid="name-address1-input"
              disabled={card.saving()}
              value={draft().address1}
              onInput={e => card.update({ address1: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('name.detail.address2')}>
            <TextField
              label={t('name.detail.address2')}
              hideLabel
              width="full"
              data-testid="name-address2-input"
              disabled={card.saving()}
              value={draft().address2}
              onInput={e => card.update({ address2: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('label.country')}>
            <TextField
              label={t('label.country')}
              hideLabel
              width="long"
              data-testid="name-country-input"
              disabled={card.saving()}
              value={draft().country}
              onInput={e => card.update({ country: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('label.phone')}>
            <TextField
              label={t('label.phone')}
              hideLabel
              type="tel"
              width="long"
              data-testid="name-phone-input"
              disabled={card.saving()}
              value={draft().phone}
              onInput={e => card.update({ phone: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('label.email')}>
            <TextField
              label={t('label.email')}
              hideLabel
              type="email"
              width="full"
              data-testid="name-email-input"
              disabled={card.saving()}
              value={draft().email}
              onInput={e => card.update({ email: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('label.website')}>
            <TextField
              label={t('label.website')}
              hideLabel
              type="url"
              width="full"
              data-testid="name-website-input"
              disabled={card.saving()}
              value={draft().website}
              onInput={e => card.update({ website: e.currentTarget.value })}
            />
          </Property>
        </PropertyList>
      </Show>
    </NameCard>
  );
};

// ── Identifiers & terms ────────────────────────────────────────────────────

export const TermsCard = (props: CardProps & { currencies: Currency[] }) => {
  const card = createCardEditor({
    fields: ['currencyId', 'freightFactor'] as const,
    start: () => termsDraft(props.name),
    save: async draft => {
      const input = termsUpdate(props.name, draft);
      if (!changesSomething(input)) return undefined;
      return updateNameOutcome(
        await graphqlFetch(UpdateCentralName, { storeId: props.storeId, input })
      );
    },
    onSaved: () => props.onSaved(),
  });
  const draft = () => card.draft() ?? termsDraft(props.name);
  const currencyCode = () =>
    props.currencies.find(c => c.id === props.name.currencyId)?.code ??
    props.name.currencyId;
  // Inactive currencies are offered only when the name already has one.
  const currencyOptions = createMemo(() =>
    props.currencies
      .filter(c => c.isActive || c.id === props.name.currencyId)
      .map(c => ({ value: c.id, label: c.code }))
  );
  // A currency is for a supplier: shown for one, or when one is already set.
  const showsCurrency = () =>
    hasRole(props.name, 'supplier') || !!props.name.currencyId;
  const number = (value: number | null) =>
    value === null ? <Unset /> : formatNumber(value);

  return (
    <NameCard
      title={t('configure.customers-suppliers.terms-card')}
      testId="name-terms-card"
      editing={card.editing()}
      saving={card.saving()}
      error={card.errorOn('form')}
      onEdit={card.begin}
      onCancel={card.cancel}
      onSave={() => void card.save()}
    >
      <Show
        when={card.editing()}
        fallback={
          <PropertyList columns={2}>
            <Property
              label={t('label.chargeCode')}
              testId="name-terms-charge-code"
            >
              <TextValue value={props.name.chargeCode} />
            </Property>
            <Show when={showsCurrency()}>
              <Property
                label={t('label.currency')}
                testId="name-terms-currency"
              >
                <TextValue value={currencyCode()} />
              </Property>
            </Show>
            <Property label={t('label.margin')} testId="name-terms-margin">
              {number(props.name.margin)}
            </Property>
            <Property
              label={t('label.freight-factor')}
              testId="name-terms-freight-factor"
            >
              {number(props.name.freightFactor)}
            </Property>
            <Property label={t('label.hsh-code')} testId="name-terms-hsh-code">
              <TextValue value={props.name.hshCode} />
            </Property>
            <Property label={t('label.hsh-name')} testId="name-terms-hsh-name">
              <TextValue value={props.name.hshName} />
            </Property>
          </PropertyList>
        }
      >
        <PropertyList editing>
          <Property label={t('label.chargeCode')}>
            <TextField
              label={t('label.chargeCode')}
              hideLabel
              width="short"
              data-testid="name-charge-code-input"
              disabled={card.saving()}
              value={draft().chargeCode}
              onInput={e => card.update({ chargeCode: e.currentTarget.value })}
            />
          </Property>
          <Show when={showsCurrency()}>
            <Property label={t('label.currency')}>
              <Select
                label={t('label.currency')}
                hideLabel
                width="short"
                clearable
                testId="name-currency-select"
                disabled={card.saving()}
                options={currencyOptions()}
                value={draft().currencyId || undefined}
                error={card.errorOn('currencyId')}
                onValueChange={currencyId => card.update({ currencyId })}
                onClear={() => card.update({ currencyId: '' })}
              />
            </Property>
          </Show>
          <Property label={t('label.margin')}>
            <NumberField
              label={t('label.margin')}
              hideLabel
              allowNegative
              decimalLimit={2}
              data-testid="name-margin-input"
              disabled={card.saving()}
              value={draft().margin}
              onChange={margin => card.update({ margin })}
            />
          </Property>
          <Property label={t('label.freight-factor')}>
            <NumberField
              label={t('label.freight-factor')}
              hideLabel
              decimalLimit={2}
              data-testid="name-freight-factor-input"
              errorTestId="name-freight-factor-error"
              disabled={card.saving()}
              value={draft().freightFactor}
              error={card.errorOn('freightFactor')}
              onChange={freightFactor => card.update({ freightFactor })}
            />
          </Property>
          <Property label={t('label.hsh-code')}>
            <TextField
              label={t('label.hsh-code')}
              hideLabel
              width="short"
              data-testid="name-hsh-code-input"
              disabled={card.saving()}
              value={draft().hshCode}
              onInput={e => card.update({ hshCode: e.currentTarget.value })}
            />
          </Property>
          <Property label={t('label.hsh-name')}>
            <TextField
              label={t('label.hsh-name')}
              hideLabel
              width="full"
              data-testid="name-hsh-name-input"
              disabled={card.saving()}
              value={draft().hshName}
              onInput={e => card.update({ hshName: e.currentTarget.value })}
            />
          </Property>
        </PropertyList>
      </Show>
    </NameCard>
  );
};

// ── Stores that see them ───────────────────────────────────────────────────

export const StoresCard = (
  props: CardProps & { joins: Join[]; stores: StoreOption[] }
) => {
  const card = createCardEditor({
    fields: [] as const,
    start: () => ({ storeIds: props.joins.map(join => join.storeId) }),
    save: async draft =>
      visibilityOutcome(
        await graphqlFetch(SetCentralNameVisibility, {
          storeId: props.storeId,
          input: visibilityInput(props.name.id, draft.storeIds),
        })
      ),
    onSaved: () => props.onSaved(),
  });
  const ticked = () => card.draft()?.storeIds ?? [];
  const [search, setSearch] = createSignal('');
  const shown = createMemo(() => storesMatching(props.stores, search()));
  const seesAs = (join: Join) =>
    [
      join.nameIsCustomer ? t('label.customer') : undefined,
      join.nameIsSupplier ? t('label.supplier') : undefined,
    ]
      .filter(Boolean)
      .join(', ');

  return (
    <NameCard
      title={t('configure.customers-suppliers.stores-card')}
      testId="name-stores-card"
      editing={card.editing()}
      saving={card.saving()}
      error={card.errorOn('form')}
      onEdit={() => {
        setSearch('');
        card.begin();
      }}
      onCancel={card.cancel}
      onSave={() => void card.save()}
    >
      <Show
        when={card.editing()}
        fallback={
          <Show
            when={props.joins.length > 0}
            fallback={
              <Text variant="bodySmall">
                {t('configure.customers-suppliers.no-stores')}
              </Text>
            }
          >
            <Table label={t('configure.customers-suppliers.stores-card')}>
              <thead>
                <tr>
                  <th>{t('label.code')}</th>
                  <th>{t('label.store')}</th>
                  <th>{t('configure.customers-suppliers.sees-as')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.joins}>
                  {join => (
                    <tr data-testid="name-store-row">
                      <td>{join.storeCode}</td>
                      <td>{join.storeName}</td>
                      <td>{seesAs(join)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </Table>
          </Show>
        }
      >
        <Stack gap="sm">
          <Text variant="bodySmall">
            {t('configure.customers-suppliers.stores-help')}
          </Text>
          <SearchField
            label={t('placeholder.search-by-name-or-code')}
            placeholder={t('placeholder.search-by-name-or-code')}
            debounceMs={0}
            data-testid="name-store-search"
            value={search()}
            onSearch={setSearch}
          />
          <For
            each={shown()}
            fallback={
              <Text variant="bodySmall">
                {t('configure.customers-suppliers.no-stores-match')}
              </Text>
            }
          >
            {store => (
              <Checkbox
                label={`${store.code} · ${store.name}`}
                testId={`name-store-option-${store.code}`}
                disabled={card.saving()}
                checked={ticked().includes(store.id)}
                onChange={on =>
                  card.update({ storeIds: withStore(ticked(), store.id, on) })
                }
              />
            )}
          </For>
        </Stack>
      </Show>
    </NameCard>
  );
};
