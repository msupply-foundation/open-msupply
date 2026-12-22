import { createResource, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { isCentralStandalone } from '../../../api/serverInfo';
import { hasPermissionInAnyStore } from '../../../store/storeContext';
import { FieldRow } from '../../../ui/elements/inputs/FieldRow';
import { Button } from '../../../ui/elements/buttons/Button';
import { t, locale } from '../../../intl';
import {
  forecastingConfigured,
  forecastingProperties,
  gapsConfigured,
  gapsProperties,
  parseAllowedValues,
  SUPPLY_LEVEL_KEY,
  type NamePropertyInput,
} from './propertySets';
import { SupplyLevelsModal } from './SupplyLevelsModal';
import { configureReasonKey } from './configureAccess';
import {
  ConfigureNameProperties,
  NameProperties,
} from './nameProperties.generated';
import { Stack } from '../../../ui/layout/Stack/Stack';

/*
 * Configuration (spec/settings/ui-surface.md § Configuration) — shown only to
 * a Server Admin on the central server (gated by the page, OMS-REG-SET-05.24).
 * Each action is independently gated FURTHER (rules § Configuration):
 *  - All three write the same name-property configuration, which the server
 *    allows only with EDIT_CENTRAL_DATA and NAME_PROPERTIES_MUTATE together.
 *    Without either, each button stays on screen, disabled, with its reason
 *    beside it (ui-standards/validation § permission gating;
 *    OMS-REG-SET-05.25, .26). A Forbidden that still reaches the server
 *    surfaces through the app's global Permission-denied surface —
 *    graphqlFetch detects the error before any nested field is read, so the
 *    reference app's crash is not reproduced (D51).
 */
export const ConfigurationSection = () => {
  // The catalogue of existing name properties: drives the
  // Initialise/Re-initialise button labels and seeds the supply-level editor.
  // Non-suspending read (kdd/solid-reactivity-pitfalls § no remounts).
  const [propertiesData, { refetch }] = createResource(async () => {
    const result = await graphqlFetch(NameProperties, {});
    return result.kind === 'success'
      ? result.data.nameProperties.nodes
      : undefined;
  });
  const properties = () => gated(propertiesData) ?? [];
  const loading = () => propertiesData.loading;

  const existingKeys = () => properties().map(node => node.property.key);
  const supplyLevelValues = () =>
    parseAllowedValues(
      properties().find(node => node.property.key === SUPPLY_LEVEL_KEY)
        ?.property.allowedValues
    );

  const [initialising, setInitialising] = createSignal<
    'gaps' | 'forecasting'
  >();
  const [supplyOpen, setSupplyOpen] = createSignal(false);

  // The server's rule for the configuration write, mirrored: both permissions,
  // from any of the user's stores (the server checks this write with no
  // store), so a Server Admin who holds them only in the central store can
  // configure from any store. One reason for Initialise and Configure supply
  // levels, naming the permission the user is missing (configureAccess.ts).
  const configureReason = () => {
    const key = configureReasonKey(hasPermissionInAnyStore);
    return key ? t(key) : undefined;
  };

  // Initialise / Re-initialise — the same idempotent, all-or-nothing upsert
  // either time (OMS-REG-SET-05.15/.16; atomicity is server-side, contract
  // § Configuration). Default fetch options on purpose: a Forbidden routes to
  // the global Permission-denied modal (OMS-REG-SET-05.25, D51), any other
  // failure to the global unexpected-error modal.
  const initialise = async (
    which: 'gaps' | 'forecasting',
    input: NamePropertyInput[]
  ) => {
    setInitialising(which);
    const result = await graphqlFetch(ConfigureNameProperties, { input });
    if (result.kind === 'success') await refetch();
    setInitialising(undefined);
  };

  const initialiseLabel = (configured: boolean) =>
    configured ? t('button.re-initialise') : t('button.initialise');

  return (
    <Stack>
      <FieldRow label={t('label.initialise-store-properties-gaps')}>
        <Button
          variant="secondary"
          loading={initialising() === 'gaps'}
          disabled={loading() || initialising() != null || !!configureReason()}
          disabledReason={configureReason()}
          title={t('tooltip.re-initialise-in-language', {
            language: locale(),
          })}
          onClick={() => void initialise('gaps', gapsProperties(locale()))}
          data-testid="initialise-gaps"
        >
          {initialiseLabel(gapsConfigured(existingKeys()))}
        </Button>
      </FieldRow>
      {/* Left out of Independent open mSupply, as programs are. GAPS
          initialises the same properties, so supply interval and buffer
          stock can still be set up there. */}
      <Show when={!isCentralStandalone()}>
        <FieldRow
          label={t(
            'label.initialise-store-properties-population-based-forecasting'
          )}
        >
          <Button
            variant="secondary"
            loading={initialising() === 'forecasting'}
            disabled={
              loading() || initialising() != null || !!configureReason()
            }
            disabledReason={configureReason()}
            title={t('tooltip.re-initialise-in-language', {
              language: locale(),
            })}
            onClick={() =>
              void initialise('forecasting', forecastingProperties(locale()))
            }
            data-testid="initialise-forecasting"
          >
            {initialiseLabel(forecastingConfigured(existingKeys()))}
          </Button>
        </FieldRow>
      </Show>
      <FieldRow label={t('label.configure-supply-level')}>
        <Button
          variant="secondary"
          disabled={!!configureReason()}
          disabledReason={configureReason()}
          onClick={() => setSupplyOpen(true)}
          data-testid="configure-supply-levels"
        >
          {t('label.edit')}
        </Button>
      </FieldRow>
      <SupplyLevelsModal
        open={supplyOpen()}
        initialValues={supplyLevelValues()}
        onClose={() => setSupplyOpen(false)}
        onSaved={() => void refetch()}
      />
    </Stack>
  );
};
