import type { Component } from 'solid-js';
import { t } from '@/intl';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { ConfigurationSection } from '@/sections/settings/configuration/ConfigurationSection';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';

// Configure › This server › Configuration: Settings › Configuration (#3326) —
// the section that was an accordion panel on the Settings page, hosted as its
// own Configure page as it is. Who sees it is the registry's
// (configurePages.ts), which keeps settings/sectionVisibility.ts's rule for the
// section.
const ConfigurationPage: Component = () => (
  <ConfigurePageFrame title={t('heading.configuration')}>
    <ContentContainer size="form" align="start">
      <ConfigurationSection />
    </ContentContainer>
  </ConfigurePageFrame>
);

export default ConfigurationPage;
