import { createResource, type Accessor } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import {
  CentralStoreSites,
  type CentralStoreSitesResult,
} from './storeRecords.generated';
import type {
  CentralStore,
  StoreDraft,
  StoreField,
  StoreMode,
} from './storeEditor';

/*
 * A store's own fields — name, code, site, mode and supplying store — as the
 * Add store dialog and the store page's General card both edit them. Each is
 * an explicit, labelled control; the owner holds the draft and the message a
 * rule put beside a field.
 */

export type StoreSite =
  CentralStoreSitesResult['centralServer']['site']['sites']['nodes'][number];

const fetchSites = async () => {
  const result = await graphqlFetch(CentralStoreSites, {});
  return result.kind === 'success'
    ? result.data.centralServer.site.sites.nodes
    : undefined;
};

/** The sites a store can be on. Read without suspending: it first loads while
 *  a dialog or an editing card is already open. */
export const createSites = (): Accessor<StoreSite[]> => {
  const [sites] = createResource(fetchSites);
  return () => gated(sites) ?? [];
};

/** A site as the picker and the page name it: its name, then its code. */
export const siteLabel = (site: StoreSite): string =>
  site.code && site.code !== site.name
    ? `${site.name} (${site.code})`
    : site.name;

/** A store as the supplying-store picker names it. */
export const storeLabel = (store: Pick<CentralStore, 'code' | 'name'>) =>
  `${store.name} (${store.code})`;

export const modeLabel = (mode: StoreMode): string =>
  mode === 'DISPENSARY' ? t('dispensary') : t('label.store');

/** The status column's badge: disabled stands out. */
export const StoreStatusBadge = (props: { isDisabled: boolean }) => (
  <StatusBadge
    label={
      props.isDisabled
        ? t('configure.store-records.disabled')
        : t('label.enabled')
    }
    tone={props.isDisabled ? 'neutral' : 'success'}
  />
);

const isStoreMode = (value: string): value is StoreMode =>
  value === 'STORE' || value === 'DISPENSARY';

export const StoreFields = (props: {
  draft: StoreDraft;
  update: (patch: Partial<StoreDraft>) => void;
  errorOn: (field: StoreField) => string | undefined;
  sites: StoreSite[];
  /** The stores this one may be supplied by (storeEditor's
   *  supplyingStoreChoices). */
  supplyingStores: CentralStore[];
  disabled: boolean;
}) => (
  <>
    <TextField
      label={t('label.name')}
      required
      width="full"
      data-testid="store-name-input"
      errorTestId="store-name-error"
      disabled={props.disabled}
      value={props.draft.name}
      error={props.errorOn('name')}
      onInput={e => props.update({ name: e.currentTarget.value })}
    />
    <TextField
      label={t('label.code')}
      required
      width="short"
      data-testid="store-code-input"
      errorTestId="store-code-error"
      disabled={props.disabled}
      value={props.draft.code}
      error={props.errorOn('code')}
      onInput={e => props.update({ code: e.currentTarget.value })}
    />
    <Select
      label={t('configure.store-records.site')}
      required
      width="short"
      testId="store-site-select"
      placeholder={t('configure.store-records.site-placeholder')}
      disabled={props.disabled}
      options={props.sites.map(site => ({
        value: String(site.id),
        label: siteLabel(site),
      }))}
      value={
        props.draft.siteId === undefined
          ? undefined
          : String(props.draft.siteId)
      }
      error={props.errorOn('siteId')}
      onValueChange={value => props.update({ siteId: Number(value) })}
    />
    <Select
      label={t('label.mode')}
      required
      width="short"
      testId="store-mode-select"
      disabled={props.disabled}
      options={[
        { value: 'STORE', label: modeLabel('STORE') },
        { value: 'DISPENSARY', label: modeLabel('DISPENSARY') },
      ]}
      value={props.draft.storeMode}
      onValueChange={value => {
        if (isStoreMode(value)) props.update({ storeMode: value });
      }}
    />
    <Combobox
      label={t('configure.store-records.supplying-store')}
      width="short"
      inputTestId="store-supplying-store-input"
      errorTestId="store-supplying-store-error"
      helperText={t('configure.store-records.supplying-store-help')}
      disabled={props.disabled}
      items={props.supplyingStores}
      itemToString={storeLabel}
      itemToValue={store => store.id}
      value={props.draft.supplyingStoreId ?? undefined}
      error={props.errorOn('supplyingStoreId')}
      onChange={store => props.update({ supplyingStoreId: store?.id ?? null })}
    />
  </>
);
