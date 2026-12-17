import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CheckIcon } from '@/ui/icons';

/**
 * Done, as the tenders prototype draws it on the stage page: a greyed-out
 * "Uploaded to Health Supply Hub" with a tick, beside the step that comes
 * next (hsh ui-surface H2).
 */
export const UploadedToHshButton = () => (
  <Button
    variant="secondary"
    icon={<CheckIcon />}
    disabled
    data-testid="tender-source-uploaded"
  >
    {t('tender.sourcing.uploaded-button')}
  </Button>
);
