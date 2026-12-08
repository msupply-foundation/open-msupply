import type { JSX } from 'solid-js';
import { t } from '@/intl';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { LockIcon } from '@/ui/icons';

/**
 * "Your team only", beside the label or title of something suppliers never
 * see: the word says it, the icon backs it up. A state, so a neutral
 * StatusBadge, not a Tag (which says what kind of record something is). The
 * one definition of the badge: a supplier's notes show it with a lock
 * (sourcing SRC-03.19); the Plan tab's Internal notes and documents card with
 * a crossed-out eye, as the prototype draws it (plan PLN-05.14).
 */
export const TeamOnlyBadge = (props: {
  id?: string;
  /** The badge's icon; a lock unless given. */
  icon?: JSX.Element;
  /** `data-testid` (e2e/TESTIDS.md); `tender-team-only-tag` unless given. */
  testId?: string;
}) => (
  <span id={props.id}>
    <StatusBadge
      label={t('tender.team-only')}
      icon={props.icon ?? <LockIcon />}
      testId={props.testId ?? 'tender-team-only-tag'}
    />
  </span>
);
