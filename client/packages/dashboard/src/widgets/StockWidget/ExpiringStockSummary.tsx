import React from 'react';
import {
  ApiException,
  DateUtils,
  RANGE_SPLIT_CHAR,
  RouteBuilder,
  StatsPanel,
  useFormatDateTime,
  useFormatNumber,
  usePreferences,
  useTranslation,
} from '@openmsupply-client/common';

import { AppRoute } from '@openmsupply-client/config';
import { useStockCounts } from '../../api';

const DAYS_TILL_EXPIRY = 30;

interface ExpiringStockSummaryProps {
  panelContext: string;
}

export const ExpiringStockSummary = ({
  panelContext,
}: ExpiringStockSummaryProps) => {
  const t = useTranslation();
  const formatNumber = useFormatNumber();

  const {
    firstThresholdForExpiringItems: firstThreshold,
    secondThresholdForExpiringItems: secondThreshold,
  } = usePreferences();

  const { stats, isLoading, isError, error } = useStockCounts(DAYS_TILL_EXPIRY);

  const { customDate, urlQueryDate, formatDaysFromToday } = useFormatDateTime();
  const today = new Date();
  // A batch is usable to the end of its expiry day, so expired stops at
  // yesterday and expiring soon starts today — the same windows as the counts.
  // Expiring soon stops the day before day 30, where the 30-89 day range starts.
  const yesterday = DateUtils.addDays(today, -1);
  const lastSoonDay = DateUtils.addDays(today, DAYS_TILL_EXPIRY - 1);

  const getExpiredUrlQuery = `${RANGE_SPLIT_CHAR}${customDate(
    yesterday,
    urlQueryDate
  )}`;
  const getExpiredInAMonthUrlQuery = `${customDate(
    today,
    urlQueryDate
  )}${RANGE_SPLIT_CHAR}${customDate(lastSoonDay, urlQueryDate)}`;

  const haveThreshold =
    (firstThreshold && firstThreshold > 0) ||
    (secondThreshold && secondThreshold > 0);

  const getBatchesExpiryDateRange = (first: number, second: number): string =>
    `${formatDaysFromToday(first)}_${formatDaysFromToday(second)}`;

  return (
    <StatsPanel
      error={error as unknown as ApiException}
      isError={isError}
      isLoading={isLoading}
      title={t('heading.expiring-stock')}
      panelContext={panelContext}
      testId="dashboard-panel-inventory.expiring-stock"
      stats={[
        {
          label: t('label.expired-batches', {
            count: Math.round(stats?.expired || 0),
          }),
          value: formatNumber.round(stats?.expired),
          link: RouteBuilder.create(AppRoute.Inventory)
            .addPart(AppRoute.Stock)
            .addQuery({
              expiryDate: getExpiredUrlQuery,
            })
            .build(),
          statContext: `${panelContext}-expired`,
          testId: 'dashboard-stat-inventory.expiring-stock.expired',
        },
        {
          label: t('label.batches-expiring-soon', {
            count: Math.round(stats?.expiringSoon || 0),
          }),
          value: formatNumber.round(stats?.expiringSoon),
          link: RouteBuilder.create(AppRoute.Inventory)
            .addPart(AppRoute.Stock)
            .addQuery({
              expiryDate: getExpiredInAMonthUrlQuery,
            })
            .build(),
          statContext: `${panelContext}-expiring-soon`,
          testId: 'dashboard-stat-inventory.expiring-stock.expiring-soon',
        },
        {
          label: t('label.batches-expiring-between-days'),
          value: formatNumber.round(stats?.expiringInNextThreeMonths),
          link: RouteBuilder.create(AppRoute.Inventory)
            .addPart(AppRoute.Stock)
            .addQuery({
              expiryDate: getBatchesExpiryDateRange(30, 89), // Note this is between 30 and 90 days to exclude the 90th day we only use 89. This aligns with the backend filter `expiring_in_next_three_months` server/graphql/general/src/queries/stock_counts.rs
            })
            .build(),
          statContext: `${panelContext}-batches-expiring-between-days`,
          testId:
            'dashboard-stat-inventory.expiring-stock.expiring-three-months',
        },
        ...(haveThreshold
          ? [
              {
                label: t('label.batches-expiring-in-days', {
                  firstThreshold,
                  secondThreshold,
                }),
                value: formatNumber.round(stats?.expiringBetweenThresholds),
                link: RouteBuilder.create(AppRoute.Inventory)
                  .addPart(AppRoute.Stock)
                  .addQuery({
                    expiryDate: getBatchesExpiryDateRange(
                      firstThreshold ?? 0,
                      secondThreshold ?? 0
                    ),
                  })
                  .build(),
                statContext: `${panelContext}-batches-expiring-in-days`,
                testId:
                  'dashboard-stat-inventory.expiring-stock.expiring-between',
              },
            ]
          : []),
      ]}
      link={RouteBuilder.create(AppRoute.Inventory)
        .addPart(AppRoute.Stock)
        .build()}
    />
  );
};
