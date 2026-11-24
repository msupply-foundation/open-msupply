import { splitProps, type JSX } from 'solid-js';
import styles from './ContentContainer.module.css';

export interface ContentContainerProps extends JSX.HTMLAttributes<HTMLDivElement> {
  /**
   * The reading-column cap this content grows to before it stops widening and
   * aligns in the page body:
   *  - `form` (default) — a comfortable two-column form (`--measure-form`)
   *  - `prose` — single-column reading text (`--measure-prose`)
   *  - `detail` — a record's detail tab whose cards set fields three to a
   *    row (`--measure-detail`)
   *  - `wide` — dense forms / dashboards (`--measure-wide`)
   */
  size?: 'form' | 'prose' | 'detail' | 'wide';
  /**
   * Add the Page body's edge padding to the container itself. For form content
   * inside a `fillBody` body — a mixed table+form detail view whose Page is
   * full-bleed for the tables, so there's no body padding for the form to
   * inherit. Off by default (the body owns padding on a normal page).
   */
  padded?: boolean;
  /**
   * Where the capped column sits once it stops growing: `center` (default —
   * the reading-column convention for forms/prose) or `start` — hug the
   * reading start edge (logical, so the right edge in RTL) for tool-like /
   * reference pages where a stable origin scans better than centring.
   */
  align?: 'center' | 'start';
}

/*
 * ContentContainer — the CONTENT MEASURE (see kdd/form-layout). A centred
 * reading column that caps how wide its content grows so a form or a block of
 * prose stays readable on a wide monitor instead of sprawling edge to edge.
 *
 * Owns ONLY max-inline-size + auto inline margins — NOT padding. The Page
 * frame's body already owns the edge padding (Page.module.css), so measure is
 * a CONTENT choice a section opts into, not frame geometry: a table page skips
 * it (full-bleed via Page `fillBody`), a form page wraps its body in one. Pure
 * layout, no styling of what's inside. Hand-rolled, pure CSS + tokens.
 */
export const ContentContainer = (props: ContentContainerProps) => {
  const [local, rest] = splitProps(props, [
    'size',
    'padded',
    'align',
    'class',
    'children',
  ]);
  return (
    <div
      class={
        local.class ? `${styles.container} ${local.class}` : styles.container
      }
      data-size={local.size ?? 'form'}
      data-padded={local.padded ? '' : undefined}
      data-align={local.align ?? 'center'}
      {...rest}
    >
      {local.children}
    </div>
  );
};
