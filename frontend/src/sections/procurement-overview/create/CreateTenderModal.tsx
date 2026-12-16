import { type Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { generateUUID } from '@/uuid';
import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
} from '@/api/graphql';
import { t } from '@/intl';
import {
  TenderBasicsWindow,
  type BasicsSaveResult,
} from '../../procurement/basics/TenderBasicsWindow';
import type { TenderBasics } from '../../procurement/basics/tenderBasics';
import { createTenderInput, newTenderPath } from './createTender';
import { InsertTender } from './createTender.generated';

export interface CreateTenderModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The New tender window (spec/procurement/overview S2): creates the tender
 * from its description and Method choice, then opens it on its Plan step.
 */
export const CreateTenderModal: Component<CreateTenderModalProps> = props => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();

  const create = async (form: TenderBasics): Promise<BasicsSaveResult> => {
    // The window saves only once a method is chosen.
    if (form.method === '') return { saved: false };
    const result = await graphqlFetch(
      InsertTender,
      {
        storeId: params.storeId,
        input: createTenderInput(generateUUID(), {
          ...form,
          method: form.method,
        }),
      },
      { returnGraphqlErrors: true }
    );
    if (result.kind === 'graphqlError') {
      if (isForbidden(result.errors)) {
        reportPermissionDenied(missingPermissions(result.errors));
        props.onClose();
        return { saved: false };
      }
      return {
        saved: false,
        message: `${t('tender.overview.create-failed')} ${result.message}`,
      };
    }
    // A transport failure has already reached the global modal.
    if (result.kind !== 'success') return { saved: false };
    const response = result.data.insertTender;
    if (response.__typename !== 'TenderNode')
      return {
        saved: false,
        message:
          response.__typename === 'InsertTenderError'
            ? response.error.description
            : t('tender.overview.create-failed'),
      };
    navigate(newTenderPath(params.storeId, response.id));
    return { saved: true };
  };

  return (
    <TenderBasicsWindow
      open={props.open}
      onClose={props.onClose}
      onSave={create}
    />
  );
};
