import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { AppearanceSection } from '@/sections/settings/display/AppearanceSection';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › This server › Appearance: the server's Custom theme and Custom
// logo, which apply for everyone using it. Who sees it is the registry's
// (configurePages.ts): a Server Admin, as the two rows always were.
const AppearancePage: Component = () => (
  <ConfigurePageFrame title={t('configure.page.appearance')}>
    <ContentContainer size="form" align="start">
      <AppearanceSection />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default AppearancePage;
