import { Show, type Component } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { Button } from '@/ui/elements/buttons/Button';
import { ContentFooter } from '@/ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '@/ui/layout/ContentFooter/ContentFooterActions';
import type { NextAction } from './TenderPageContext';

/**
 * The tender page's pinned footer: the open tab's Next action at the inline
 * end, as its main action. No footer while the open tab has none (the Summary
 * and Log tabs, a step past its stage, a table with rows selected, whose
 * bulk-action bar takes the footer's place).
 */
export const TenderPageFooter: Component<{
  action: NextAction | undefined;
}> = props => (
  <Show when={props.action}>
    {action => (
      <ContentFooter>
        <ContentFooterActions>
          <Button
            variant="primary"
            icon={
              action().icon ? <Dynamic component={action().icon} /> : undefined
            }
            data-testid={action().testId}
            onClick={() => action().onPress()}
          >
            {action().label}
          </Button>
        </ContentFooterActions>
      </ContentFooter>
    )}
  </Show>
);
