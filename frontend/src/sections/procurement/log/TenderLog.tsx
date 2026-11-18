import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ActivityLogPanel } from '@/domain/activityLog';
import { useTenderPage } from '../frame/TenderPageContext';

// The tender's log (spec/procurement ui-surface S3), in the page's side
// panel: the app's shared activity log against the tender, read only, as a
// stacked list. Its high-risk entries are the quote corrections, so the
// switch and the tags call them that. Shown only to a user who can view the
// log.
export const TenderLog: Component = () => {
  const page = useTenderPage();
  return (
    <ActivityLogPanel
      storeId={page.storeId}
      recordId={page.tenderId}
      layout="list"
      filterable
      highRiskWords={{
        filter: t('tender.log.only-quote-corrections'),
        tag: t('tender.log.correction'),
        none: t('tender.log.no-corrections'),
      }}
    />
  );
};
