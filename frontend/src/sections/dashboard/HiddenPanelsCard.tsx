import { For, type JSX } from 'solid-js';
import { t } from '@/intl';
import { DashboardCard } from '@/ui/elements/dashboard/DashboardCard';
import { LockIcon } from '@/ui/icons';
import styles from './HiddenPanelsCard.module.css';

/*
 * The Hidden panels card (OMS-REG-DB-01.68): names each widget the user cannot
 * read any panel of, so someone with trimmed permissions — and whoever
 * supports them — can see what the dashboard would otherwise show and that a
 * permission is what keeps it away, instead of a screen of error tiles or a
 * silent gap.
 *
 * Presentational: which widgets, and where in the grid the card sits, are the
 * body's (last in the grid, after any plugin widgets). Not a link — nothing
 * here can be opened without the permission it names as missing.
 */
export const HiddenPanelsCard = (props: {
  /** The hidden widgets' titles, already translated, in render order. */
  names: readonly string[];
}): JSX.Element => (
  <DashboardCard
    title={t('dashboard.hidden-panels')}
    icon={<LockIcon />}
    testId="dashboard-hidden-panels"
  >
    <p class={styles.text}>{t('messages.dashboard-hidden-panels')}</p>
    <ul class={styles.list}>
      <For each={props.names}>
        {name => (
          <li class={styles.item} data-testid="dashboard-hidden-panel">
            <span class={styles.icon} aria-hidden="true">
              <LockIcon />
            </span>
            {name}
          </li>
        )}
      </For>
    </ul>
  </DashboardCard>
);
