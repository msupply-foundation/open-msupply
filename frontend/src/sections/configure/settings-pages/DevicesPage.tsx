import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { DevicesSection } from '@/sections/settings/devices/DevicesSection';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › You and your device › Devices: Settings › Devices (#3326) — the
// section that was an accordion panel on the Settings page, hosted as its own
// Configure page as it is. Who sees it is the registry's (configurePages.ts),
// which keeps settings/sectionVisibility.ts's rule for the section.
const DevicesPage: Component = () => (
  <ConfigurePageFrame title={t('heading.devices')}>
    <ContentContainer size="form" align="start">
      <DevicesSection />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default DevicesPage;
