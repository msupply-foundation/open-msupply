import { createResource, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { t, tPlural } from '@/intl';
import { storePath } from '@/nav/storeRelativePath';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '@/ui/layout/Detail/RecordHeader';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralMasterList } from './masterLists.generated';
import { MasterListDetailsCard } from './MasterListDetailsCard';
import { MasterListItemsCard } from './MasterListItemsCard';
import { MasterListStoresCard } from './MasterListStoresCard';

/*
 * Configure › Master lists › one list (#3326), laid out as the Configure
 * prototype's MasterListRecord: a back link to Master lists, the list's name
 * with its status and its facts (code · items · stores), then three panels —
 * Details (edited in place), Items (its lines) and Stores (its joins). Every
 * change is saved when the user confirms it; the list reloads after each, so
 * the header's counts follow.
 */
const MasterListRecordPage: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();
  const listPath = () => storePath(params.storeId, 'configure/master-lists');

  const [data, { refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async variables => {
      const result = await graphqlFetch(CentralMasterList, variables);
      // null: no list has this id (the not-found notice); undefined: the
      // read failed, already shown by the global error modal.
      return result.kind === 'success'
        ? result.data.centralServer.masterList.masterList
        : undefined;
    }
  );
  // Non-suspending: the list reloads under the open page after each change.
  const list = () => gated(data) ?? undefined;
  const reload = () => void refetch();

  return (
    <ConfigurePageFrame title={t('master-lists')} fillBody>
      <DetailCanvas scroll>
        <Show
          when={list()}
          fallback={
            <Show when={!notFound(data)}>
              <Spinner />
            </Show>
          }
        >
          {current => (
            <>
              <RecordHeader
                back={{ label: t('master-lists'), to: listPath() }}
                title={current().name}
                status={<ActiveStatusBadge isActive={current().isActive} />}
                facts={[
                  current().code || t('configure.master-lists.no-code'),
                  tPlural(
                    'configure.master-lists.item-count',
                    current().lineCount,
                    { count: current().lineCount }
                  ),
                  tPlural(
                    'configure.master-lists.store-count',
                    current().nameCount,
                    { count: current().nameCount }
                  ),
                  ...(current().isProgram ? [t('label.program')] : []),
                ]}
              />
              <MasterListDetailsCard
                storeId={params.storeId}
                list={current()}
                onSaved={reload}
              />
              <MasterListItemsCard
                storeId={params.storeId}
                masterListId={current().id}
                onChanged={reload}
              />
              <MasterListStoresCard
                storeId={params.storeId}
                masterListId={current().id}
                onChanged={reload}
              />
            </>
          )}
        </Show>
      </DetailCanvas>
      <Show when={notFound(data)}>
        <NotFoundNotice
          testId="master-list-not-found-notice"
          title={t('configure.master-lists.error.not-found')}
          description={t('configure.master-lists.not-found-description')}
          onClose={() => navigate(listPath())}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default MasterListRecordPage;
