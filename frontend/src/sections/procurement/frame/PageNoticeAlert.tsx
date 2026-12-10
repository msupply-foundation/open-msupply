import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import type { PageNotice } from './TenderPageContext';

/**
 * What just happened, as the tenders prototype draws it: a success alert
 * with its headline in bold, what that means after it, and Dismiss, which
 * clears it. The headline and its meaning are separate strings, so no
 * language's sentence is cut apart. Where it sits, and whether it has
 * Dismiss there, are the host's: the top of the page body on most tabs, and
 * in the Source tab's own flow there.
 */
export const PageNoticeAlert: Component<{
  notice: PageNotice;
  onDismiss: () => void;
  /** `false` where the page under the notice holds its next step. */
  dismissible?: boolean;
}> = props => {
  return (
    <Alert
      severity={props.notice.severity ?? 'success'}
      testId={props.notice.testId}
    >
      <strong>{props.notice.headline}</strong>
      <Show when={props.notice.detail}>{detail => <> {detail()}</>}</Show>
      <Show when={props.dismissible !== false}>
        {' '}
        <InlineLinkButton
          tone="action"
          testId="tender-notice-dismiss"
          onClick={() => props.onDismiss()}
        >
          {t('button.dismiss')}
        </InlineLinkButton>
      </Show>
      <Show when={props.notice.lines?.length}>
        <ul data-testid={`${props.notice.testId}-details`}>
          <For each={props.notice.lines}>{line => <li>{line}</li>}</For>
        </ul>
      </Show>
    </Alert>
  );
};
