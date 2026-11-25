import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Tag } from '@/ui/elements/feedback/Tag';
import { Toolbar } from '@/ui/layout/Header/Toolbar';
import type { TenderFrameFragment } from '../tender.generated';
import { TenderStatusBadge } from './StatusHistory';
import { kindTags, stageFact, termLine, type TenderTag } from './tenderDetails';
import styles from './TenderHeader.module.css';

// A tag colour per kind of tag, so the kind is learned.
const TAG_COLOUR: Record<TenderTag['kind'], string> = {
  method: 'var(--tag-violet)',
  sourcing: 'var(--tag-teal)',
  term: 'var(--tag-neutral)',
};

// The breadcrumb's status slot (spec S1 § header): the status badge, the one
// detail that matters at this stage, then what kind of tender it is. Each
// part wraps under the tender's name on its own when the line can't hold it
// (the breadcrumb's `wrapStatus`), the tags as one group.
export const TenderTitleStatus: Component<{
  tender: TenderFrameFragment;
  /** Opens the log, for a user who can view it. */
  onViewLog?: () => void;
}> = props => (
  <>
    <TenderStatusBadge tender={props.tender} onViewLog={props.onViewLog} />
    <Show when={stageFact(props.tender, new Date())}>
      {fact => (
        <span class={styles.detail} data-testid="tender-stage-detail">
          {fact().text}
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
            {t('tender.details.our-reference', {
              reference: line().reference,
            })}
          </span>
        </Show>
      </Toolbar>
    )}
  </Show>
);
