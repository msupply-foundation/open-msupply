import { createMemo, createResource, createRoot } from 'solid-js';
import { graphqlFetch } from '../../api/graphql';
import { gated } from '../../api/gated';
import { sameFetchedValue } from '../../typeHelpers';
import { CustomFieldDefinitions } from './customFields.generated';
import type { CustomFieldDef } from './parse';

// Custom-field DEFINITIONS cache, keyed by scope
// (spec/ui-standards/custom-fields › definitions). Definitions come from
// central config by sync, and the SAME scope is read by a list, a detail tab,
// and a toolbar at once — so one lazy, de-duplicated fetch per scope is shared
// by every consumer, refetched when a sync run completes
// (`invalidateCustomFieldDefinitions`). Modelled on
// `createStoreScopedResource`, but keyed by the scope string (not the store):
// definitions are not store-scoped.
//
// The read is NON-SUSPENDING (kdd/solid-reactivity-pitfalls › no remounts on
// interaction): a detail tab first-fetches when the user switches to it, so a
// suspending read would tear down the open detail page. `noSuspense` gates on
// `resource.state`, never `.latest` alone.

export interface CustomFieldDefinitionsReader {
  /**
   * The scope's definitions, read without ever suspending ([] until loaded).
   */
  noSuspense: () => CustomFieldDef[];
  /** True while the first fetch for this scope is in flight. */
  loading: () => boolean;
}

type CachedReader = CustomFieldDefinitionsReader & { refetch: () => void };

const cache = new Map<string, CachedReader>();

const build = (scope: string): CachedReader =>
  createRoot(() => {
    // The only refetch is the post-sync one (`invalidate…` below), a
    // background load: its failure opens no global modal over whatever screen
    // is open, and keeps the definitions already held rather than emptying
    // every tab, list and toolbar reading the scope. A failed first load has
    // nothing to keep and falls back to [].
    const [resource, { refetch }] = createResource<
      CustomFieldDef[],
      string,
      'background'
    >(
      () => scope,
      async (s, info) => {
        const result = await graphqlFetch(
          CustomFieldDefinitions,
          { scope: s },
          { background: info.refetching === 'background' }
        );
        if (result.kind === 'success') return result.data.customFields.nodes;
        return info.value ?? [];
      }
    );
    // An owned memo with the equal-data boundary, as in storeScopedResource's
    // noSuspense (kdd/solid-reactivity-pitfalls §16): the post-sync refetch
    // flips `resource.state` on every run, and a failed load mints a fresh [],
    // so an unchanged refetch must stop here rather than wake every list, tab
    // and toolbar reading the scope (OMS-REG-SYNC-03.32).
    const noSuspense = createMemo(() => gated(resource) ?? [], undefined, {
      equals: sameFetchedValue,
    });
    // The first fetch only. The scope never changes, so any later load is a
    // refetch of definitions already on screen (after a sync), and reading it
    // as loading would swap the custom-fields tabs for a spinner on every
    // completed run (OMS-REG-SYNC-03.32). An owned memo, like noSuspense, so
    // the state churn of a refetch wakes no reader.
    const loading = createMemo(
      () => resource.state === 'unresolved' || resource.state === 'pending'
    );
    return {
      noSuspense,
      loading,
      refetch: () => {
        void refetch('background');
      },
    };
  });

// The shared definitions reader for a scope — one per scope, kept for the
// session. Reading `noSuspense()` arms the lazy fetch.
export const customFieldDefinitions = (
  scope: string
): CustomFieldDefinitionsReader => {
  const existing = cache.get(scope);
  if (existing) return existing;
  const reader = build(scope);
  cache.set(scope, reader);
  return reader;
};

/** Refetch every scope a screen has read: a sync can add or change
 * definitions. A scope never read stays unbuilt. */
export const invalidateCustomFieldDefinitions = (): void => {
  for (const reader of cache.values()) reader.refetch();
};
