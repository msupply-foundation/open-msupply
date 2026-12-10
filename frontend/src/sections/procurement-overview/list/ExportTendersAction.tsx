import type { Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { toCsv } from '@/domain/reportFiles';
import { ListExportAction } from '@/domain/reportFiles/ListExportAction';
import {
  browserTimezoneOffsetHours,
  tenderExportHeaders,
  tenderExportRows,
  tenderExportVariables,
  type TenderListState,
} from '../tenderOverview';
import { Tenders } from './tenders.generated';

export interface ExportTendersActionProps {
  storeId: string;
  /** The list's current filter and order; the export matches both. */
  state: () => Pick<TenderListState, 'filter' | 'sort'>;
}

// The tenders list Export (spec/procurement/overview S1): the shared CSV and
// Excel split button, fed every tender matching the list's filter on every
// page, with every column in the default order.
export const ExportTendersAction: Component<
  ExportTendersActionProps
> = props => {
  const buildCsv = async (): Promise<string | null> => {
    const result = await graphqlFetch(
      Tenders,
      tenderExportVariables(
        props.storeId,
        props.state(),
        browserTimezoneOffsetHours()
      )
    );
    if (result.kind !== 'success') return null;
    const nodes = result.data.tenders.nodes;
    return nodes.length
      ? toCsv(tenderExportHeaders(), tenderExportRows(nodes))
      : null;
  };

  return (
    <ListExportAction
      storeId={props.storeId}
      buildCsv={buildCsv}
      listName={t('filename.tenders')}
    />
  );
};
