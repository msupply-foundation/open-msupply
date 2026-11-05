import type { Component } from 'solid-js';
import { ActivityLogPanel } from '@/domain/activityLog';
import { useTenderPage } from '../frame/TenderPageContext';

// The Log tab (spec/procurement ui-surface S3): the app's shared activity-log
// list against the tender, read only, with its Event and High risk only
// filters. The tab itself is shown only to a user who can view the log.
export const TenderLogTab: Component = () => {
  const page = useTenderPage();
  return (
    <ActivityLogPanel
      storeId={page.storeId}
      recordId={page.tenderId}
      filterable
    />
  );
};
