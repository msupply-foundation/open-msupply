import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ActivityLogPanel } from '@/domain/activityLog';
import { useTenderPage } from '../frame/TenderPageContext';

// The tender's log (spec/procurement ui-surface S3), in the page's side
// panel: the app's shared activity log against the tender, read only, as a
// stacked list. Its high-risk entries are the quote corrections, so the
// switch and the tags call them that. Shown only to a user who can view the
// log. Kept mounted while the panel is closed (so it slides like any panel and
// keeps its filters); `open` says when to read the log afresh. A changed
// custom field (the Category among them) reads by its name and value words.
export const TenderLog: Component<{ open: boolean }> = props => {
  const page = useTenderPage();
  return (
    <ActivityLogPanel
      storeId={page.storeId}
      recordId={page.tenderId}
      customFieldScope="tender"
      layout="list"
      open={props.open}
      filterable
      highRiskWords={{
        filter: t('tender.log.only-quote-corrections'),
        tag: t('tender.log.correction'),
        none: t('tender.log.no-corrections'),
      }}
    />
  );
};
