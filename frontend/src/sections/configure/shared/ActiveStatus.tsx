import { t } from '@/intl';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Text } from '@/ui/elements/typography/Text';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';

/*
 * Active and inactive, for central records that are never deleted (#3326): a
 * unit, currency or reason still named on old records is made inactive
 * instead, and can be made active again.
 */

/** The record's state as a word — for a table's Status column. */
export const activeLabel = (isActive: boolean): string =>
  isActive ? t('label.active') : t('label.inactive');

/** The state as a badge: an inactive record stands out in a list. */
export const ActiveStatusBadge = (props: { isActive: boolean }) => (
  <StatusBadge
    label={activeLabel(props.isActive)}
    tone={props.isActive ? 'success' : 'neutral'}
  />
);

/** The editor's control: a switch labelled Active, with what inactive means
 *  for this kind of record under it. */
export const ActiveToggle = (props: {
  checked: boolean;
  onChange: (isActive: boolean) => void;
  disabled?: boolean;
  /** What making one inactive does, already translated. */
  help: string;
  testId: string;
}) => (
  <Stack gap="sm">
    <ToggleSwitch
      label={t('label.active')}
      testId={props.testId}
      disabled={props.disabled}
      checked={props.checked}
      onChange={checked => props.onChange(checked)}
    />
    <Text variant="bodySmall">{props.help}</Text>
  </Stack>
);
