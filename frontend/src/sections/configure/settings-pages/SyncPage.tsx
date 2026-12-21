import type { Component } from 'solid-js';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { isCentralServer, isCentralStandalone } from '@/api/serverInfo';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { SyncSection } from '@/sections/settings/sync/SyncSection';
import {
  showCentralSyncControls,
  showOwnSyncSettings,
} from '@/sections/settings/sectionVisibility';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › This server › Sync: Settings › Synchronisation (#3326) — the
// section that was an accordion panel on the Settings page, hosted as its own
// Configure page as it is. Who sees it is the registry's (configurePages.ts),
// which keeps settings/sectionVisibility.ts's rule for the section. Within it,
// the central-only controls (maintenance mode, the pauses) keep their own rule,
// and a standalone central, which syncs with nothing above it, gets only those
// (OMS-REG-SET-02.17).
const access = () => ({
  serverAdmin: hasPermission('SERVER_ADMIN'),
  centralServer: isCentralServer(),
});

const SyncPage: Component = () => (
  <ConfigurePageFrame title={t('configure.page.sync')}>
    <ContentContainer size="form" align="start">
      <SyncSection
        showCentralControls={showCentralSyncControls(access())}
        showOwnSync={showOwnSyncSettings(isCentralStandalone())}
      />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default SyncPage;
