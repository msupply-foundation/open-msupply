import { t } from '@/intl';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { LockIcon } from '@/ui/icons';

/**
 * "Your team only", with a lock, beside the label of a field suppliers never
 * see (a supplier's notes): the word says it, the lock backs it up. A state of
 * the field, so a neutral StatusBadge, not a Tag (which says what kind of
 * record something is).
 */
export const TeamOnlyBadge = (props: { id?: string }) => (
  <span id={props.id}>
    <StatusBadge
      label={t('tender.team-only')}
      icon={<LockIcon />}
      testId="tender-team-only-tag"
    />
  </span>
);
