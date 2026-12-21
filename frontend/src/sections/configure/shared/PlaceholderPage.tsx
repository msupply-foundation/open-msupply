import { t, type LocaleKey } from '@/intl';
import { EmptyState } from '@/ui/elements/feedback/EmptyState';
import { ConfigurePageFrame } from './ConfigurePageFrame';

/*
 * A Configure page that is not built yet (#3326): its title and an empty
 * state, so the page's route, index entry and gate exist before its screen
 * does. The page's own folder replaces this with the real screen
 * (configurePages.ts says how).
 */
export const PlaceholderPage = (props: { labelKey: LocaleKey }) => (
  <ConfigurePageFrame title={t(props.labelKey)}>
    <EmptyState
      title={t('configure.placeholder.title')}
      message={t('configure.placeholder.message')}
      data-testid="configure-placeholder"
    />
  </ConfigurePageFrame>
);
