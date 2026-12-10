import type { Component } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { ImportIcon } from '@/ui/icons';

// The list's Import action (ui-surface S1 § layout). Its label reads _Import_,
// not "Upload assets" — that is the key's own text.
//
// Importing needs ASSET_MUTATE, as creating does. Without it the button stays
// on screen, disabled with the reason beside it (OMS-REG-CCE-07.23).
export const ImportEquipmentAction: Component<{
  onOpen: () => void;
  disabledReason?: string | undefined;
}> = props => (
  <Button
    variant="secondary"
    icon={<ImportIcon />}
    data-testid="import-equipment-button"
    disabled={!!props.disabledReason}
    disabledReason={props.disabledReason}
    onClick={() => props.onOpen()}
  >
    {t('button.upload-assets')}
  </Button>
);
