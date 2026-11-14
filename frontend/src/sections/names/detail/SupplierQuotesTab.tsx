import { createResource } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { homeCurrency, t } from '../../../intl';
import { createTableConfig } from '../../../api/createTableConfig';
import { DataTable, type Column } from '../../../ui/elements/table/DataTable';
import { StatusChip } from '../../../ui/elements/feedback/StatusChip';
import {
  getCellDefinition,
  getDateCell,
  getNumberCell,
  getTextCell,
} from '../../../ui/elements/table/tableHelpers';
import { remToPx } from '../../../ui/utils/rem';
import { tenderStatusColour } from '../../procurement/frame/tenderStatus';
import { SupplierTenderQuotes } from '../names.generated';
import {
  supplierQuoteRows,
  tenderPath,
  type SupplierQuoteRow,
} from './supplierQuotes';

// S4 Quotes tab — a read-only table of the supplier's quotes on the active
// store's tenders (OMS-REG-PRCM-SRC-11). The data is procurement's
// (spec/procurement/sourcing rules › the supplier's Quotes tab); this tab
// only lists it, and selecting a row opens that quote's tender. Nothing here
// can be changed: a quote is changed on its tender (OMS-REG-PRCM-SRC-11.7).
// The page mounts it only when the tab is shown, so the read never goes out
// for a user or site that can't see it.

export const SupplierQuotesTab: Component<{ supplierId: string }> = props => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const tableConfig = createTableConfig({
    tableId: 'names-supplier-quotes',
  });

  const [data] = createResource(
    () => props.supplierId,
    async supplierId => {
      const result = await graphqlFetch(SupplierTenderQuotes, {
        storeId: params.storeId,
        supplierId,
      });
      if (result.kind !== 'success') return [];
      return result.data.supplierTenderQuotes.nodes;
    }
  );

  // Non-suspending read (opened on interaction — the tab mounts when picked).
  const rows = (): SupplierQuoteRow[] =>
    supplierQuoteRows(gated(data) ?? [], homeCurrency());

  // No sort keys: the server's order (newest tender first, then line order)
  // is the order the tab shows (OMS-REG-PRCM-SRC-11.3).
  // Each size is a floor the column keeps, so they are held to what the
  // values need and the longer texts wrap to two lines: the eleven columns
  // then fit 1440 px with the menu collapsed.
  const columns = (): Column<SupplierQuoteRow, never>[] => [
    {
      c: { key: 'tender' },
      header: () => t('tender.supplier-quotes.tender'),
      ...getTextCell({ wrapLines: 2 }),
      size: remToPx(9),
    },
    {
      c: { key: 'tenderStatus' },
      header: () => t('tender.supplier-quotes.tender-status'),
      // The same chip the tenders list shows for the status.
      cell: info => (
        <StatusChip
          label={info.getValue<string>()}
          colour={tenderStatusColour(info.row.original.status)}
        />
      ),
      meta: { headerPosition: 'badge' },
      size: remToPx(8.5),
    },
    {
      c: { key: 'lineNumber' },
      header: () => t('label.line-number'),
      ...getNumberCell(),
      size: remToPx(3.5),
    },
    {
      c: { key: 'itemCode' },
      header: () => t('label.item-code'),
      ...getCellDefinition('itemCode'),
    },
    {
      c: { key: 'itemName' },
      header: () => t('label.item-name'),
      ...getCellDefinition('itemName', { wrapLines: 2 }),
      size: remToPx(10),
    },
    {
      c: { key: 'packSize' },
      header: () => t('label.pack-size'),
      ...getCellDefinition('packSize'),
    },
    {
      c: { key: 'numberOfPacks' },
      header: () => t('label.number-of-packs'),
      ...getCellDefinition('numberOfPacks'),
    },
    {
      // Already formatted in the quote's own currency; the number cell
      // right-aligns it and passes the text through.
      c: { key: 'pricePerPack' },
      header: () => t('label.price-per-pack'),
      ...getNumberCell(),
      size: remToPx(7.5),
    },
    {
      c: { key: 'manufacturer' },
      header: () => t('label.manufacturer'),
      ...getCellDefinition('manufacturer', { wrapLines: 2 }),
      size: remToPx(8),
    },
    {
      c: { key: 'dateResponded' },
      header: () => t('tender.sourcing.date-responded'),
      ...getDateCell(),
    },
    {
      c: { key: 'evaluation' },
      header: () => t('label.evaluation'),
      ...getTextCell({ wrapLines: 2 }),
      size: remToPx(8),
    },
  ];

  return (
    <DataTable
      columns={columns()}
      rows={rows()}
      rowKey={r => r.id}
      loading={data.loading}
      emptyMessage={t('tender.sourcing.no-quotes-yet')}
      config={tableConfig.config()}
      setConfig={tableConfig.setConfig}
      configIsDefault={tableConfig.isConfigDefault()}
      onSaveGlobalDefault={
        tableConfig.canSaveGlobalDefault()
          ? tableConfig.saveGlobalTableConfig
          : undefined
      }
      // Selecting a quote opens its tender (OMS-REG-PRCM-SRC-11.8).
      onRowClick={row => navigate(tenderPath(params.storeId, row.tenderId))}
      rowHref={row => tenderPath(params.storeId, row.tenderId)}
    />
  );
};
