import { campaignsResource } from '../domain/campaign/campaignsResource';
import { cliniciansResource } from '../domain/clinician/clinicianResource';
import { currenciesResource } from '../domain/currency/currencyResource';
import { invalidateCustomFieldDefinitions } from '../domain/customFields/customFieldsResource';
import { masterListsResource } from '../domain/masterList/masterListResource';
import {
  programRegistriesResource,
  programsResource,
} from '../domain/program/programResource';
import { reasonOptionsResource } from '../domain/reasonOptions/reasonOptionsResource';
import { shippingMethodsResource } from '../domain/shippingMethod/shippingMethodResource';
import { vvmStatusesResource } from '../domain/vvmStatus/vvmStatusResource';
import { invalidateGlobalTableConfigs } from './createTableConfig';

/**
 * Mark every app-wide cache of synced data stale, so what a sync run delivered
 * shows without a reload (spec/sync-modal › After a run completes: "cached
 * data is refreshed", OMS-REG-SYNC-03.31). Called when a run completes.
 *
 * Each cache refetches only if a screen has read it; one never read stays
 * unbuilt and loads fresh on its first read. An unchanged refetch publishes
 * nothing (OMS-REG-SYNC-03.32): the caches' noSuspense memos hold the original
 * value.
 *
 * Listed by direct call, not a registry (kdd/explicit-composition): a new
 * app-wide cache of synced data is added here. The cold-chain notification
 * band is not listed because it polls on its own timer.
 */
export const invalidateSharedCaches = (): void => {
  campaignsResource.invalidate();
  cliniciansResource.invalidate();
  currenciesResource.invalidate();
  masterListsResource.invalidate();
  programRegistriesResource.invalidate();
  programsResource.invalidate();
  reasonOptionsResource.invalidate();
  shippingMethodsResource.invalidate();
  vvmStatusesResource.invalidate();
  invalidateGlobalTableConfigs();
  invalidateCustomFieldDefinitions();
};
