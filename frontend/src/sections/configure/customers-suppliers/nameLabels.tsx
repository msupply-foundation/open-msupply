import { For } from 'solid-js';
import { t, type LocaleKey } from '@/intl';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { HStack } from '@/ui/layout/Stack/HStack';
import type { NameMark, NameRole } from './nameEditor';

/*
 * The words and marks the Customers & suppliers screens share: the Show
 * filter's plurals, and the badges that say a name is a store, on hold or
 * deleted (the list's Status column and the record's header).
 */

export const ROLE_PLURAL_KEYS: Record<NameRole, LocaleKey> = {
  customer: 'configure.customers-suppliers.role.customers',
  supplier: 'configure.customers-suppliers.role.suppliers',
  manufacturer: 'configure.customers-suppliers.role.manufacturers',
  donor: 'configure.customers-suppliers.role.donors',
};

const MARK_LABEL_KEYS: Record<NameMark, LocaleKey> = {
  store: 'label.store',
  'on-hold': 'label.on-hold',
  deleted: 'configure.customers-suppliers.deleted',
};

const MARK_TONE: Record<NameMark, 'info' | 'warning' | 'neutral'> = {
  store: 'info',
  'on-hold': 'warning',
  deleted: 'neutral',
};

export const MarkBadges = (props: { marks: NameMark[] }) => (
  <HStack gap="sm" wrap>
    <For each={props.marks}>
      {mark => (
        <StatusBadge
          label={t(MARK_LABEL_KEYS[mark])}
          tone={MARK_TONE[mark]}
          testId={`name-mark-${mark}`}
        />
      )}
    </For>
  </HStack>
);
