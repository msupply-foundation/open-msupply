import type { Component } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { PlusCircleIcon } from '@/ui/icons';
import { ALT_N } from '@/ui/utils/shortcuts';

// The list's New asset action (ui-surface S1 § layout).
//
// Creating needs ASSET_MUTATE. Without it the button stays on screen, disabled
// with the reason beside it (rules › permissions, OMS-REG-CCE-05.25;
// ui-standards/validation § permission gating). The server does NOT back this
// up: `insertAsset` checks `AddAsset`, which store access alone satisfies
// (contract › permissions), so this gate is the only thing holding back a user
// without ASSET_MUTATE. The list registers Alt+N itself, with the same reason,
// so the shortcut and the palette agree with the button.
export const CreateAssetAction: Component<{
  onOpen: () => void;
  disabledReason?: string | undefined;
}> = props => (
  <Button
    variant="primary"
    icon={<PlusCircleIcon />}
    shortcut={ALT_N}
    data-testid="new-asset-button"
    disabled={!!props.disabledReason}
    disabledReason={props.disabledReason}
    onClick={() => props.onOpen()}
  >
    {t('button.new-asset')}
  </Button>
);
