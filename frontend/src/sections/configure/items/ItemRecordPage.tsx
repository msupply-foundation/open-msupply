import { createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { t } from '@/intl';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '@/ui/layout/Detail/RecordHeader';
import { CentralIcon } from '@/ui/icons';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralItem, CentralItemPickers } from './items.generated';
import { CentralItemStoreJoins } from './itemLinks.generated';
import { ITEM_TYPE_LABEL } from './itemEditor';
import { DetailsCard } from './DetailsCard';
import { PackagingCard } from './PackagingCard';
import { CategoriesCard } from './CategoriesCard';
import { WarningsCard } from './WarningsCard';
import { DirectionsCard } from './DirectionsCard';
import { StoreSettingsCard } from './StoreSettingsCard';

/*
 * Configure › Master data › Items › an item (#3326): what the item is for
 * every store, laid out as the Configure prototype's item page — a record
 * header (back to Items, the name, one facts line), then one card per group
 * of fields. Each card is edited in place and saved on its own when the user
 * confirms (no change bar in this pass); one card is edited at a time.
 * Directions and store settings are records of their own, each added,
 * changed or removed in a short dialog.
 *
 * Left out of the prototype's panels: Availability, Variants, Ancillary items
 * and Custom fields (variants, ancillary and bundled items are edited on the
 * store's item page).
 */

type EditableCard = 'details' | 'packaging' | 'categories' | 'warnings';

const ItemRecordPage: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();
  const [editing, setEditing] = createSignal<EditableCard>();
  const listHref = () => `/${params.storeId}/configure/items`;

  // `null`: the server has no such item; undefined: the read failed (the
  // global error modal has it), so the spinner stays.
  const [itemData, { refetch: refetchItem }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async ({ storeId, id }) => {
      const result = await graphqlFetch(CentralItem, { storeId, id });
      return result.kind === 'success'
        ? result.data.centralServer.item.item
        : undefined;
    }
  );
  // Non-suspending: a refetch after a save must not remount the cards.
  const item = () => gated(itemData) ?? undefined;

  const [pickersData] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralItemPickers, { storeId });
      return result.kind === 'success' ? result.data.centralServer : undefined;
    }
  );
  const pickers = () => gated(pickersData);

  const [joinsData, { refetch: refetchJoins }] = createResource(
    () => ({ storeId: params.storeId, itemId: params.id }),
    async ({ storeId, itemId }) => {
      const result = await graphqlFetch(CentralItemStoreJoins, {
        storeId,
        itemId,
      });
      return result.kind === 'success'
        ? result.data.centralServer.itemStoreJoin.itemStoreJoins.nodes
        : undefined;
    }
  );

  const closeCard = () => setEditing(undefined);
  const cardSaved = () => {
    setEditing(undefined);
    void refetchItem();
  };

  return (
    <ConfigurePageFrame title={t('items')} fillBody>
      <Show when={notFound(itemData)}>
        <NotFoundNotice
          testId="item-not-found-notice"
          title={t('configure.items.not-found-title')}
          description={t('configure.items.not-found-description')}
          onClose={() => navigate(listHref())}
        />
      </Show>
      <Show when={item()} fallback={<Spinner center />}>
        {current => (
          <DetailCanvas scroll>
            <RecordHeader
              back={{ label: t('configure.items.back'), to: listHref() }}
              title={current().name}
              status={<ActiveStatusBadge isActive={current().isActive} />}
              facts={[
                current().code,
                current().unit?.name ?? t('configure.items.no-unit'),
                t(ITEM_TYPE_LABEL[current().type]),
              ]}
              scope={
                <>
                  <CentralIcon aria-hidden="true" />
                  {t('configure.scope.every-store')}
                </>
              }
            />
            <DetailsCard
              storeId={params.storeId}
              editing={editing() === 'details'}
              canEdit={editing() === undefined}
              onEdit={() => setEditing('details')}
              onClose={closeCard}
              onSaved={cardSaved}
              item={current()}
              units={pickers()?.unit.units.nodes ?? []}
            />
            <PackagingCard
              storeId={params.storeId}
              editing={editing() === 'packaging'}
              canEdit={editing() === undefined}
              onEdit={() => setEditing('packaging')}
              onClose={closeCard}
              onSaved={cardSaved}
              item={current()}
              locationTypes={pickers()?.locationType.locationTypes.nodes ?? []}
            />
            <CategoriesCard
              storeId={params.storeId}
              editing={editing() === 'categories'}
              canEdit={editing() === undefined}
              onEdit={() => setEditing('categories')}
              onClose={closeCard}
              onSaved={cardSaved}
              item={current()}
              categories={pickers()?.itemCategory.categories.nodes ?? []}
            />
            <WarningsCard
              storeId={params.storeId}
              editing={editing() === 'warnings'}
              canEdit={editing() === undefined}
              onEdit={() => setEditing('warnings')}
              onClose={closeCard}
              onSaved={cardSaved}
              item={current()}
              warnings={pickers()?.itemWarning.warnings.nodes ?? []}
            />
            <DirectionsCard
              storeId={params.storeId}
              item={current()}
              canEdit={editing() === undefined}
              onSaved={() => void refetchItem()}
            />
            <StoreSettingsCard
              storeId={params.storeId}
              itemId={current().id}
              joins={gated(joinsData) ?? []}
              loading={joinsData.loading}
              stores={pickers()?.store.stores.nodes ?? []}
              canEdit={editing() === undefined}
              onSaved={() => void refetchJoins()}
            />
          </DetailCanvas>
        )}
      </Show>
    </ConfigurePageFrame>
  );
};

export default ItemRecordPage;
