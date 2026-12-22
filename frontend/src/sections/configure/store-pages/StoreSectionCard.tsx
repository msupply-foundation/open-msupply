import { Show, type JSX } from 'solid-js';
import { Alert } from '@/ui/elements/feedback/Alert';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';

/*
 * One section of a Configure › Store page. The page's own Edit, Save and
 * Cancel (pageEdit.ts) open, save and close every section at once, so the
 * section has no buttons of its own: it shows its fields, and a rule about
 * the section as a whole in the banner under them. A rule about one field
 * shows beside that field, which the owner places.
 */
export const StoreSectionCard = (props: {
  title: string;
  /** The section's test id; its banner's is `<testId>-error`. */
  testId: string;
  /** The banner message, already translated. */
  error?: string | undefined;
  children: JSX.Element;
}) => (
  <DetailCard title={props.title} surface="panel" testId={props.testId}>
    {props.children}
    <Show when={props.error}>
      <Alert severity="error" testId={`${props.testId}-error`}>
        {props.error}
      </Alert>
    </Show>
  </DetailCard>
);
