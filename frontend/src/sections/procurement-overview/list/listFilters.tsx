import { t } from '@/intl';
import {
  FilterDateRange,
  FilterMultiSelect,
  FilterSelect,
  FilterTextInput,
  constructFilters,
  type Filter,
} from '@/ui/elements/selectors/FilterBar';
import {
  TENDER_ATTENTIONS,
  tenderAttentionLabel,
  type TenderFilter,
} from '../tenderOverview';
import {
  TENDER_STATUSES,
  tenderStatusLabel,
} from '../../procurement/frame/tenderStatus';

// The tenders list's filters (spec/procurement/overview S1 § filters). The map
// is keyed by every key of the generated TenderFilterInput, so a filter the
// schema gains forces a decision here: a definition to expose it, or null to
// dismiss it. The map's key order is the toolbar's display order.
const FILTERS: Filter<TenderFilter>[] = constructFilters<TenderFilter>({
  descriptionOrReference: {
    label: () => t('tender.overview.filter-search'),
    render: props => (
      <FilterTextInput
        label={t('tender.overview.filter-search')}
        testId={props.testId}
        placeholder={t('placeholder.search')}
        value={props.filter().descriptionOrReference?.like ?? ''}
        onInput={value =>
          props.setPartialFilter({
            descriptionOrReference: value ? { like: value } : null,
          })
        }
      />
    ),
  },
  // Any of the chosen statuses, offered in lifecycle order.
  status: {
    label: () => t('label.status'),
    render: props => (
      <FilterMultiSelect
        label={t('label.status')}
        testId={props.testId}
        placeholder={t('label.any')}
        values={props.filter().status?.equalAny ?? []}
        options={TENDER_STATUSES.map(status => ({
          value: status,
          label: tenderStatusLabel(status),
        }))}
        onChange={values =>
          props.setPartialFilter({
            status: values.length ? { equalAny: values } : null,
          })
        }
      />
    ),
  },
  // A recorded date: days after today can't be picked.
  createdDatetime: {
    label: () => t('label.created'),
    render: props => (
      <FilterDateRange
        type="dateTime"
        label={t('label.created')}
        testId={props.testId}
        disableFuture
        value={props.filter().createdDatetime}
        onChange={value => props.setPartialFilter({ createdDatetime: value })}
      />
    ),
  },
  advertisedDatetime: {
    label: () => t('tender.overview.filter-advertised'),
    render: props => (
      <FilterDateRange
        type="dateTime"
        label={t('tender.overview.filter-advertised')}
        testId={props.testId}
        disableFuture
        value={props.filter().advertisedDatetime}
        onChange={value =>
          props.setPartialFilter({ advertisedDatetime: value })
        }
      />
    ),
  },
  attention: {
    label: () => t('tender.overview.filter-attention'),
    render: props => (
      <FilterSelect
        label={t('tender.overview.filter-attention')}
        testId={props.testId}
        value={props.filter().attention ?? ''}
        options={[
          { value: '', label: t('label.any') },
          ...TENDER_ATTENTIONS.map(attention => ({
            value: attention,
            label: tenderAttentionLabel(attention),
          })),
        ]}
        onChange={value => props.setPartialFilter({ attention: value || null })}
      />
    ),
  },
  id: null,
});

export const filterFields = (): Filter<TenderFilter>[] => FILTERS;
