import { createSignal, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { HeaderToolbar } from '@/ui/layout/Header/HeaderToolbar';
import { FormRowItem } from '@/ui/layout/Form/FormRowItem';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { ChevronDownIcon, ChevronsUpIcon } from '@/ui/icons';
import type { TenderFrameFragment } from '../tender.generated';
import {
  dateText,
  methodText,
  sourcingTypeText,
  termText,
} from './tenderDetails';

// The details row under the title (spec S1 § header): method, sourcing type,
// our reference, advertisement date, deadline and term as read-only labelled
// values, with an icon-only button at the inline end that collapses and
// expands it. It starts expanded.
export const TenderDetailsRow: Component<{
  tender: TenderFrameFragment;
}> = props => {
  const [expanded, setExpanded] = createSignal(true);
  return (
    <HeaderToolbar>
      <Show when={expanded()}>
        <LabelledValue label={t('label.method')} variant="field">
          {methodText(props.tender)}
        </LabelledValue>
        <LabelledValue label={t('label.sourcing-type')} variant="field">
          {sourcingTypeText(props.tender)}
        </LabelledValue>
        <LabelledValue label={t('label.our-reference')} variant="field">
          {props.tender.reference ?? ''}
        </LabelledValue>
        <LabelledValue label={t('label.advertisement-date')} variant="field">
          {dateText(props.tender.plannedAdvertisementDatetime)}
        </LabelledValue>
        <LabelledValue label={t('label.response-deadline')} variant="field">
          {dateText(props.tender.responseDeadlineDatetime)}
        </LabelledValue>
        <LabelledValue label={t('label.term')} variant="field">
          {termText(props.tender)}
        </LabelledValue>
      </Show>
      <FormRowItem weight={0} minWidth="2.5rem">
        <IconButton
          icon={expanded() ? <ChevronsUpIcon /> : <ChevronDownIcon />}
          label={expanded() ? t('label.collapse') : t('label.expand')}
          aria-expanded={expanded()}
          data-testid="tender-details-toggle"
          onClick={() => setExpanded(!expanded())}
        />
      </FormRowItem>
    </HeaderToolbar>
  );
};
