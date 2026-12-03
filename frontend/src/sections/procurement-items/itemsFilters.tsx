import { t } from '@/intl';
import {
  FilterSelect,
  FilterTextInput,
  constructFilters,
  type Filter,
} from '@/ui/elements/selectors/FilterBar';
import { SHOW_OPTIONS, showLabel, type ItemsFilter } from './itemsList';

// The Items tab's toolbar filters (spec/procurement/items ui-surface I1 §
// toolbar): Code or name as a short text input and Show as a single-select.
// Both narrow the lines in memory, so the text applies on every keystroke.
const FILTERS: Filter<ItemsFilter>[] = constructFilters<ItemsFilter>({
  codeOrName: {
    label: () => t('label.code-or-name'),
    render: props => (
      <FilterTextInput
        label={t('label.code-or-name')}
        testId={props.testId}
        placeholder={t('label.code-or-name')}
        debounceMs={0}
        value={props.filter().codeOrName ?? ''}
        onInput={value =>
          props.setPartialFilter({ codeOrName: value === '' ? null : value })
        }
      />
    ),
  },
  show: {
    label: () => t('table.show'),
    render: props => (
      <FilterSelect
        label={t('table.show')}
        testId={props.testId}
        value={props.filter().show ?? 'ALL'}
        options={SHOW_OPTIONS.map(value => ({
          value,
          label: showLabel(value),
        }))}
        onChange={value =>
          props.setPartialFilter({
            show: value === '' || value === 'ALL' ? null : value,
          })
        }
      />
    ),
  },
});

export const itemsFilterFields = (): Filter<ItemsFilter>[] => FILTERS;
