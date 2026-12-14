import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { HshSection } from '@/sections/settings/hsh/HshSection';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › This server › Health Supply Hub: Settings › Health Supply Hub
// (#3326) — the section that was an accordion panel on the Settings page,
// hosted as its own Configure page as it is. Who sees it is the registry's
// (configurePages.ts), which keeps settings/sectionVisibility.ts's rule for the
// section.
const HshPage: Component = () => (
  <ConfigurePageFrame title={t('heading.health-supply-hub')}>
    <ContentContainer size="form" align="start">
      <HshSection />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default HshPage;
