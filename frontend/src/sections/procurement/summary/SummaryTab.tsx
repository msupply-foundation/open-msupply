import { createSignal, Show, type Component } from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { DetailSection } from '@/ui/layout/Detail/DetailSection';
import { DetailRow } from '@/ui/layout/Detail/DetailRow';
import { Stack } from '@/ui/layout/Stack/Stack';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { useTenderPage } from '../frame/TenderPageContext';
import { FinaliseWindow } from './FinaliseWindow';
import { canFinalise, finalisedSummary } from './finalise';

// The Summary tab (spec/procurement ui-surface S2): how the tender stands, and
// closing it by finalising.
// ⚠️ VERIFY (spec S2): what else the Summary tab shows is not decided; this
// holds the Finalise section only.
export const SummaryTab: Component = () => {
  const page = useTenderPage();
  const [finalising, setFinalising] = createSignal(false);

  return (
    <Show when={page.tender()}>
      {tender => (
        <>
          <ContentContainer padded>
            {/* TO-DO: `surface="panel"` goes with the tender page's `shaded`
                body. Remove it once the panel is every card's look on a page
                body (#2172). */}
            <DetailCard surface="panel" title={t('heading.finalise')}>
              <DetailSection>
                <Show
                  when={finalisedSummary(tender())}
                  fallback={
                    <Show
                      when={canFinalise(
                        tender().status,
                        hasPermission('TENDER_MUTATE')
                      )}
                    >
                      <DetailRow
                        full
                        label=""
                        align="start"
                        control={
                          <Button
                            variant="secondary"
                            data-testid="finalise-tender-button"
                            onClick={() => setFinalising(true)}
                          >
                            {t('button.finalise')}
                          </Button>
                        }
                      />
                    </Show>
                  }
                >
                  {summary => (
                    <DetailRow
                      full
                      label=""
                      align="start"
                      control={
                        <Stack gap="md">
                          <LabelledValue
                            label={t('label.reason')}
                            data-testid="tender-finalised-reason"
                          >
                            {summary().reason}
                          </LabelledValue>
                          <Show when={summary().explanation}>
                            {explanation => (
                              <LabelledValue
                                label={t('label.explanation')}
                                data-testid="tender-finalised-explanation"
                              >
                                {explanation()}
                              </LabelledValue>
                            )}
                          </Show>
                          <LabelledValue
                            label={t('label.date-finalised')}
                            data-testid="tender-finalised-date"
                          >
                            {summary().finalisedDatetime
                              ? localisedDateTime(summary().finalisedDatetime!)
                              : ''}
                          </LabelledValue>
                        </Stack>
                      }
                    />
                  )}
                </Show>
              </DetailSection>
            </DetailCard>
          </ContentContainer>
          <Show when={finalising()}>
            <FinaliseWindow
              storeId={page.storeId}
              tender={tender()}
              onClose={() => setFinalising(false)}
              onFinalised={page.refetch}
            />
          </Show>
        </>
      )}
    </Show>
  );
};
