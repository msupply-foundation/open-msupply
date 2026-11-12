import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Tag } from '@/ui/elements/feedback/Tag';
import { Toolbar } from '@/ui/layout/Header/Toolbar';
import type { TenderFrameFragment } from '../tender.generated';
import { TenderStatusBadge } from './StatusHistory';
import { kindTags, stageFact, termLine, type TenderTag } from './tenderDetails';
import styles from './TenderHeader.module.css';

// A colour per kind of tag, so the kind is learned, and none a tender
// status's colour, so no tag reads as a second status.
const TAG_COLOUR: Record<TenderTag['kind'], string> = {
  method: 'var(--status-delivered)',
  sourcing: 'var(--status-shipped)',
  term: 'var(--outline-main)',
};

// The breadcrumb's status slot (spec S1 § header): the status badge, the one
// detail that matters at this stage, then what kind of tender it is. Each
// part wraps under the tender's name on its own when the line can't hold it
// (the breadcrumb's `wrapStatus`), the tags as one group.
export const TenderTitleStatus: Component<{
  tender: TenderFrameFragment;
}> = props => (
  <>
    <TenderStatusBadge tender={props.tender} />
    <Show when={stageFact(props.tender, new Date())}>
      {fact => (
        <span class={styles.detail} data-testid="tender-stage-detail">
          {fact().label} {fact().value}
        </span>
      )}
    </Show>
    <span class={styles.tags}>
      <For each={kindTags(props.tender)}>
        {tag => (
          <Tag
            label={tag.label}
            colour={TAG_COLOUR[tag.kind]}
            testId={`tender-tag-${tag.kind}`}
          />
        )}
      </For>
    </span>
  </>
);

// The line under the title, from Confirmed on: the term as a tag and our
// reference, each only when it has a value.
export const TenderTermLine: Component<{
  tender: TenderFrameFragment;
}> = props => (
  <Show when={termLine(props.tender)}>
    {line => (
      <Toolbar>
        <Show when={line().term}>
          <Tag
            label={line().term}
            colour={TAG_COLOUR.term}
            testId="tender-tag-term"
          />
        </Show>
        <Show when={line().reference}>
          <span class={styles.detail} data-testid="tender-reference">
            {t('label.our-reference')} {line().reference}
          </span>
        </Show>
      </Toolbar>
    )}
  </Show>
);
