import { t } from '@/intl';
import { Tag } from '@/ui/elements/feedback/Tag';
import { LockIcon } from '@/ui/icons';

/**
 * "Your team only", with a lock, beside the label of a field suppliers never
 * see (a supplier's notes): the word says it, the lock backs it up.
 */
export const TeamOnlyTag = () => (
  <Tag
    label={t('tender.team-only')}
    colour="var(--tag-neutral)"
    icon={<LockIcon aria-hidden="true" />}
    testId="tender-team-only-tag"
  />
);
