import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import type { PageNotice } from './TenderPageContext';
import { noticeHeadline } from './pageNotice';

/**
 * What just happened, as the tenders prototype draws it: a success alert
 * with the first sentence in bold as the headline, the rest after it, and
 * Dismiss, which clears it. Where it sits is the host's: the top of the page
 * body on most tabs, and in the Source tab's own flow there.
 */
export const PageNoticeAlert: Component<{
  notice: PageNotice;
  onDismiss: () => void;
}> = props => {
  const parts = () => noticeHeadline(props.notice.text);
  return (
    <Alert
      severity={props.notice.severity ?? 'success'}
      testId={props.notice.testId}
    >
      <strong>{parts().lead}</strong>
      <Show when={parts().rest}>{rest => <> {rest()}</>}</Show>{' '}
      <InlineLinkButton
        tone="action"
        testId="tender-notice-dismiss"
        onClick={() => props.onDismiss()}
      >
        {t('button.dismiss')}
      </InlineLinkButton>
      <Show when={props.notice.details?.length}>
        <ul data-testid={`${props.notice.testId}-details`}>
          <For each={props.notice.details}>{detail => <li>{detail}</li>}</For>
        </ul>
      </Show>
    </Alert>
  );
};
