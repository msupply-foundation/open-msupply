import type { JSX } from 'solid-js';
import { AsyncMultiSelect } from '../../ui/elements/selectors/AsyncMultiSelect';
import { storePageFetcher, type StoreOption } from './storeResource';
import styles from './StoreSearch.module.css';

/*
 * The STORE LOOKUP role picking several stores: every store on the SERVER,
 * searched on code-or-name, each picked store a removable tag. The many-value
 * twin of StoreSearch, on AsyncMultiSelect; picked stores stay in the list,
 * ticked, and picking one again removes it (the multi-select model).
 */

const renderRow = (store: StoreOption): JSX.Element => (
  <span class={styles.option}>
    <span class={styles.code} data-testid="item-option-code">
      {store.code}
    </span>
    <span data-testid="item-option-name">{store.storeName}</span>
  </span>
);

const fetchPage = storePageFetcher();

export interface StoreMultiSearchProps {
  label: string;
  selected: StoreOption[];
  onChange: (stores: StoreOption[]) => void;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  inputTestId?: string;
}

export const StoreMultiSearch = (props: StoreMultiSearchProps): JSX.Element => (
  <AsyncMultiSelect<StoreOption>
    label={props.label}
    fetchPage={fetchPage}
    itemToString={store => store.storeName}
    itemToValue={store => store.id}
    renderItem={renderRow}
    selectedItems={props.selected}
    onChange={props.onChange}
    error={props.error}
    required={props.required}
    disabled={props.disabled}
    inputTestId={props.inputTestId ?? 'store-multi-search-input'}
  />
);
