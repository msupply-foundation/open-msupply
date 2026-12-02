import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import { Tag } from '@/ui/elements/feedback/Tag';
import { Toolbar } from '@/ui/layout/Header/Toolbar';
import type { TenderFrameFragment } from '../tender.generated';
import { kindTags, stageFact, termLine, type TenderTag } from './tenderDetails';
import { tenderStatusColour, tenderStatusLabel } from './tenderStatus';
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
// (the breadcrumb's `wrapStatus`), the tags as one group. The badge is plain
// text, not a button: the tender's details are in the header and its status
// history is in the log.
export const TenderTitleStatus: Component<{
  tender: TenderFrameFragment;
}> = props => (
  <>
    <span data-testid="tender-status-badge">
      <StatusChip
        label={tenderStatusLabel(props.tender.status)}
        colour={tenderStatusColour(props.tender.status)}
      />
    </span>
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

// The line under the title, from Confirmed on: the term as a tag, the date
// the tender was advertised once it has been, and our reference, each only
// when it has a value.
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
        <Show when={line().advertised}>
          <span class={styles.detail} data-testid="tender-advertised">
            {line().advertised}
          </span>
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
