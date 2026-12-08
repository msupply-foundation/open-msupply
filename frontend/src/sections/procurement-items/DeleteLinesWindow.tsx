import type { Component } from 'solid-js';
import { t, tPlural } from '@/intl';
import { LinesOutcomeDialog, type LinesOutcome } from '@/domain/selection';
import { TrashIcon } from '@/ui/icons';
import { deleteMessage, type TenderLine } from './itemsList';

export interface DeleteLinesWindowProps {
  /** The lines to delete, as they were when the window opened. */
  lines: readonly TenderLine[];
  /** Deletes the lines with these ids, and re-reads the list. */
  onDelete: (ids: string[]) => Promise<LinesOutcome>;
  onClose: () => void;
}

// The Delete window (spec/procurement/items ui-surface I1 § delete window):
// "Are you sure?" and how many lines it removes, Delete marked as
// destructive. It is the purchase order's Delete lines dialog, since both
// deletes answer per line and can partly succeed: busy while deleting, closed
// once every line went, and otherwise kept open saying how many went and the
// reason once.
export const DeleteLinesWindow: Component<DeleteLinesWindowProps> = props => (
  <LinesOutcomeDialog
    selectedIds={() => props.lines.map(line => line.id)}
    icon={<TrashIcon />}
    confirmLabel={t('button.delete-lines')}
    confirmMessage={deleteMessage}
    partialTitle={t('heading.some-not-deleted')}
    appliedMessage={count => tPlural('messages.deleted-lines', count)}
    testId="tender-items-delete-window"
    resultTestId="tender-items-delete-result"
    run={props.onDelete}
    onClose={props.onClose}
  />
);
