import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { SupportSection } from '@/sections/settings/support/SupportSection';
import { ServerInfo } from '@/sections/settings/support/ServerInfo';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › This server › Backups \& support: Settings › Support (#3326) —
// the section that was an accordion panel on the Settings page, hosted as its
// own Configure page as it is. Who sees it is the registry's
// (configurePages.ts), which keeps settings/sectionVisibility.ts's rule for the
// section.
const SupportPage: Component = () => (
  <ConfigurePageFrame
    // The server-info block (URL, version, QR) the Settings page carried in
    // its app bar.
    actions={<ServerInfo />}
    title={t('configure.page.backups-support')}
  >
    <ContentContainer size="form" align="start">
      <SupportSection />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default SupportPage;
