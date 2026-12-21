import type { ComponentProps } from 'solid-js';

/*
 * Icon convention carried over from the RnD prototype (itself a port of the
 * current app's MUI SvgIcons to plain SVG):
 *  - "fill" icons paint with `currentColor` (default svg fill).
 *  - "stroke" icons set fill:none and stroke:currentColor.
 * Either way, colour follows CSS `color` and size follows font-size (1em).
 *
 * Only the icons the components actually need live here — add more (from
 * @hugeicons/core-free-icons) as they're used, not speculatively.
 */

export type IconProps = ComponentProps<'svg'>;

const Stroke = (props: IconProps) => (
  <svg
    width="1em"
    height="1em"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    {...props}
  />
);

/* Hugeicons: ArrowDown01Icon */
export const ChevronDownIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" />
  </Stroke>
);

/* Directional (prev/next) — mirror in RTL via data-flip-rtl (index.css). Used
   by the date-picker month navigation. */
/* Hugeicons: ArrowLeft01Icon */
export const ChevronLeftIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M15 6C15 6 9.00001 10.4189 9 12C8.99999 13.5812 15 18 15 18" />
  </Stroke>
);

/* Hugeicons: ArrowRight01Icon */
export const ChevronRightIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M9.00005 6C9.00005 6 15 10.4189 15 12C15 13.5812 9 18 9 18" />
  </Stroke>
);

/* Hugeicons: Tick02Icon */
export const CheckIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M5 14L8.5 17.5L19 6.5" />
  </Stroke>
);

/* Hugeicons: CheckmarkCircle02Icon */
export const CheckCircleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" />
    <path d="M8 12.5L10.5 15L16 9" />
  </Stroke>
);

// Side-panel reopen affordance (the current app's SidebarIcon — a window
// frame with the inline-start pane marked; spec ui-standards/layout.md →
// page regions).
/* Hugeicons: SidebarLeftIcon */
export const SidebarIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2 12C2 8.31087 2 6.4663 2.81382 5.15877C3.1149 4.67502 3.48891 4.25427 3.91891 3.91554C5.08116 3 6.72077 3 10 3H14C17.2792 3 18.9188 3 20.0811 3.91554C20.5111 4.25427 20.8851 4.67502 21.1862 5.15877C22 6.4663 22 8.31087 22 12C22 15.6891 22 17.5337 21.1862 18.8412C20.8851 19.325 20.5111 19.7457 20.0811 20.0845C18.9188 21 17.2792 21 14 21H10C6.72077 21 5.08116 21 3.91891 20.0845C3.48891 19.7457 3.1149 19.325 2.81382 18.8412C2 17.5337 2 15.6891 2 12Z" />
    <path d="M9.5 3L9.5 21" />
    <path d="M5 7H6M5 10H6" />
  </Stroke>
);

/* Hugeicons: Cancel01Icon */
export const CloseIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M18 6L6.00081 17.9992M17.9992 18L6 6.00085" />
  </Stroke>
);

// A double chevron (stacked), pointing down. Used by the sync showcase.
/* Hugeicons: ArrowDownDoubleIcon */
export const ChevronsDownIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17.9997 12.5C17.9997 12.5 13.5807 18.5 11.9996 18.5C10.4185 18.5 5.99966 12.5 5.99966 12.5" />
    <path d="M17.9997 5.50005C17.9997 5.50005 13.5807 11.5 11.9996 11.5C10.4185 11.5 5.99966 5.5 5.99966 5.5" />
  </Stroke>
);

/* Hugeicons: ArrowUpDoubleIcon */
export const ChevronsUpIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M18 11.5C18 11.5 13.5811 5.50001 12 5.5C10.4188 5.49999 6 11.5 6 11.5" />
    <path d="M18 18.5C18 18.5 13.5811 12.5 12 12.5C10.4188 12.5 6 18.5 6 18.5" />
  </Stroke>
);

// The sidebar collapse/expand pair — a double chevron pointing at the edge the
// rail moves towards. Directional, so both mirror in RTL (where the rail sits on
// the inline-end): data-flip-rtl, like ChevronLeft/Right.
/* Hugeicons: ArrowLeftDoubleIcon */
export const ChevronsLeftIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M18.5 6C18.5 6 12.5 10.4189 12.5 12C12.5 13.5812 18.5 18 18.5 18" />
    <path d="M11.5 6C11.5 6 5.5 10.4189 5.5 12C5.5 13.5812 11.5 18 11.5 18" />
  </Stroke>
);

/* Hugeicons: ArrowRightDoubleIcon */
export const ChevronsRightIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M5.5 6C5.5 6 11.5 10.4189 11.5 12C11.5 13.5812 5.5 18 5.5 18" />
    <path d="M12.5 6C12.5 6 18.5 10.4189 18.5 12C18.5 13.5812 12.5 18 12.5 18" />
  </Stroke>
);

/* Hugeicons: Search01Icon */
export const SearchIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17 17L21 21" />
    <path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" />
  </Stroke>
);

/**
 * --- Action icons (used by buttons; from the current app via the prototype)
 * ---
 */

/* New / add */
/* Hugeicons: AddCircleIcon */
export const PlusCircleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" />
    <path d="M12 8V16M16 12H8" />
  </Stroke>
);

/* Display / brightness (the settings Display-settings section heading) */
/* Hugeicons: Sun01Icon */
export const SunIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17 12C17 14.7614 14.7614 17 12 17C9.23858 17 7 14.7614 7 12C7 9.23858 9.23858 7 12 7C14.7614 7 17 9.23858 17 12Z" />
    <path d="M12 2V3.5M12 20.5V22M19.0708 19.0713L18.0101 18.0106M5.98926 5.98926L4.9286 4.9286M22 12H20.5M3.5 12H2M19.0713 4.92871L18.0106 5.98937M5.98975 18.011L4.92909 19.0716" />
  </Stroke>
);

/* Cold — the cold half of a temperature breach kind (cold-chain monitoring),
   paired with SunIcon for hot so the direction is never colour alone */
/* Hugeicons: SnowIcon */
export const SnowflakeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12 2V22M12 2L9.5 4.5M12 2L14.5 4.5M12 22L9.5 19.5M12 22L14.5 19.5" />
    <path d="M3.33984 7L20.6603 17M3.33984 7L2.42462 10.4151M3.33984 7L6.75491 6.08478M20.6603 17L21.5755 13.5849M20.6603 17L17.2452 17.9152" />
    <path d="M3.33984 17L20.6603 7M3.33984 17L6.75491 17.9152M3.33984 17L2.42462 13.5849M20.6603 7L17.2452 6.08478M20.6603 7L21.5755 10.4151" />
  </Stroke>
);

/* Download — arrow pointing down into the tray. The LITERAL act of saving a
   file onto the device: a report, a help document, a CSV template. Not the
   Export half of an Import/Export pair — that is ExportIcon below. */
/* Hugeicons: Download01Icon */
export const DownloadIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2.99969 17.0002C2.99969 17.9302 2.99969 18.3952 3.10192 18.7767C3.37932 19.8119 4.18796 20.6206 5.22324 20.898C5.60474 21.0002 6.06972 21.0002 6.99969 21.0002L16.9997 21.0002C17.9297 21.0002 18.3947 21.0002 18.7762 20.898C19.8114 20.6206 20.6201 19.8119 20.8975 18.7767C20.9997 18.3952 20.9997 17.9302 20.9997 17.0002" />
    <path d="M16.4998 11.5002C16.4998 11.5002 13.1856 16.0002 11.9997 16.0002C10.8139 16.0002 7.49976 11.5002 7.49976 11.5002M11.9997 15.0002V3.00016" />
  </Stroke>
);

/* Upload — arrow pointing up out of the tray. The LITERAL act of sending a
   file from the device: a drop zone, a document upload. Not the Import half of
   an Import/Export pair — that is ImportIcon below. */
/* Hugeicons: Upload01Icon */
export const UploadIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2.99994 17C2.99994 17.93 2.99994 18.395 3.10216 18.7765C3.37956 19.8117 4.18821 20.6204 5.22348 20.8978C5.60498 21 6.06997 21 6.99994 21L16.9999 21C17.9299 21 18.3949 21 18.7764 20.8978C19.8117 20.6204 20.6203 19.8117 20.8977 18.7765C20.9999 18.395 20.9999 17.93 20.9999 17" />
    <path d="M16.5 7.49993C16.5 7.49993 13.1858 2.99997 12 2.99996C10.8141 2.99995 7.50002 7.49996 7.50002 7.49996M12 3.99996V16" />
  </Stroke>
);

/*
 * Import / Export — the data-transfer PAIR, aliased by INTENT rather than by
 * arrow direction (ui-standards/components § icons: "a screen names an icon by
 * intent").
 *
 * Which way each arrow points is a product decision, not a reading of the
 * glyph, and screens kept getting the pair inverted because they reached for
 * the direction words instead: import means data coming IN, so it takes the
 * arrow pointing INTO the tray, and export means data going OUT. Deciding it
 * once, here, is what stops the two halves drifting apart across call sites —
 * and matches the reference app, whose Import shows a down arrow and Export an
 * up one.
 *
 * Use these for the Import/Export pair. Keep DownloadIcon / UploadIcon for the
 * literal file acts they name — downloading a report is not an export.
 */
export const ImportIcon = DownloadIcon;
export const ExportIcon = UploadIcon;
/* Inbox tray — where an order arrives from the party it was placed
   with, as distinct from CustomersIcon (the party dispensed TO). Named
   for the picture, like TruckIcon and FileIcon: no section owns it, and
   the Cook Islands navigator's Internal Order tile (its first consumer)
   maps a tile icon to the ACT rather than to that section's menu glyph,
   which is ReplenishmentIcon. */
/* Hugeicons: InboxIcon */
export const InboxIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" />
    <path d="M21.5 13.5H16.5743C15.7322 13.5 15.0706 14.2036 14.6995 14.9472C14.2963 15.7551 13.4889 16.5 12 16.5C10.5111 16.5 9.70373 15.7551 9.30054 14.9472C8.92942 14.2036 8.26777 13.5 7.42566 13.5H2.5" />
  </Stroke>
);

/* Save */
/* Hugeicons: FloppyDiskIcon */
export const SaveIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M8 22V19C8 17.1144 8 16.1716 8.58579 15.5858C9.17157 15 10.1144 15 12 15C13.8856 15 14.8284 15 15.4142 15.5858C16 16.1716 16 17.1144 16 19V22" />
    <path d="M10 7H14" />
    <path d="M3 11.8584C3 7.28199 3 4.99376 4.38674 3.54394C4.43797 3.49038 4.49038 3.43797 4.54394 3.38674C5.99376 2 8.28199 2 12.8584 2C13.943 2 14.4655 2.00376 14.9628 2.18936C15.4417 2.3681 15.8429 2.70239 16.6452 3.37099L18.8411 5.20092C19.9027 6.08561 20.4335 6.52795 20.7168 7.13266C21 7.73737 21 8.42833 21 9.81025V13C21 16.7497 21 18.6246 20.0451 19.9389C19.7367 20.3634 19.3634 20.7367 18.9389 21.0451C17.6246 22 15.7497 22 12 22C8.25027 22 6.3754 22 5.06107 21.0451C4.6366 20.7367 4.26331 20.3634 3.95491 19.9389C3 18.6246 3 16.7497 3 13V11.8584Z" />
  </Stroke>
);

/* Print — the report/document print action */
/* Hugeicons: PrinterIcon */
export const PrinterIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17 17H18.6667C19.9128 17 20.5359 17 21 16.7321C21.304 16.5565 21.5565 16.304 21.732 16C22 15.5359 22 14.9128 22 13.6667C22 11.1744 22 9.9282 21.4641 9C21.113 8.39192 20.6081 7.88697 20 7.5359C19.0718 7 17.8256 7 15.3333 7H8.66667C6.17436 7 4.9282 7 4 7.5359C3.39192 7.88697 2.88697 8.39192 2.5359 9C2 9.9282 2 11.1744 2 13.6667C2 14.9128 2 15.5359 2.26795 16C2.44349 16.304 2.69596 16.5565 3 16.7321C3.4641 17 4.08718 17 5.33333 17H7" />
    <path d="M17 7V5C17 3.58579 17 2.87868 16.5607 2.43934C16.1213 2 15.4142 2 14 2H10C8.58579 2 7.87868 2 7.43934 2.43934C7 2.87868 7 3.58579 7 5V7" />
    <path d="M17 14V19C17 20.4142 17 21.1213 16.5607 21.5607C16.1213 22 15.4142 22 14 22H10C8.58579 22 7.87868 22 7.43934 21.5607C7 21.1213 7 20.4142 7 19V14H17Z" />
    <path d="M18.8748 10.25H18.7498M18.9998 10.25C18.9998 10.3881 18.8879 10.5 18.7498 10.5C18.6117 10.5 18.4998 10.3881 18.4998 10.25C18.4998 10.1119 18.6117 10 18.7498 10C18.8879 10 18.9998 10.1119 18.9998 10.25Z" />
  </Stroke>
);

/* Validation error / warning */
/* Hugeicons: Alert02Icon */
export const AlertTriangleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M13.9248 21H10.0752C5.44476 21 3.12955 21 2.27636 19.4939C1.42317 17.9879 2.60736 15.9914 4.97574 11.9985L6.90057 8.75333C9.17559 4.91778 10.3131 3 12 3C13.6869 3 14.8244 4.91777 17.0994 8.75332L19.0243 11.9985C21.3926 15.9914 22.5768 17.9879 21.7236 19.4939C20.8704 21 18.5552 21 13.9248 21Z" />
    <path d="M12 9V13" />
    <path d="M12.125 16.75H12M12.25 16.75C12.25 16.8881 12.1381 17 12 17C11.8619 17 11.75 16.8881 11.75 16.75C11.75 16.6119 11.8619 16.5 12 16.5C12.1381 16.5 12.25 16.6119 12.25 16.75Z" />
  </Stroke>
);

/* Offline / connection lost — the app's one "can't reach the server" mark,
   shared by the error dialog and the bottom bar's sync cell, so an outage looks
   the same wherever it surfaces. */
export const WifiOffIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M7.28 11.06C6.4613 11.4531 5.6963 11.9539 5 12.55" />
    <path d="M19 12.55C17.52997 11.3364 15.73586 10.5074 13.83 10.16" />
    <path d="M13.29 5.05C9.0568 4.66018 4.8459 5.99542 1.42 9" />
    <path d="M22.58 9C21.19413 7.78412 19.60358 6.80707 17.88 6.12" />
    <path d="M15.47 16.11C14.46282 15.3875 13.2401 14.9977 12 14.9977C10.7599 14.9977 9.5372 15.3875 8.53 16.11" />
    <path d="M12 20H11.99" />
    <path d="M2 22L22 2" />
  </Stroke>
);

/* Delete */
/* Hugeicons: Delete02Icon */
export const TrashIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M19.5 5.5L18.8803 15.5251C18.7219 18.0864 18.6428 19.3671 18.0008 20.2879C17.6833 20.7431 17.2747 21.1273 16.8007 21.416C15.8421 22 14.559 22 11.9927 22C9.42312 22 8.1383 22 7.17905 21.4149C6.7048 21.1257 6.296 20.7408 5.97868 20.2848C5.33688 19.3626 5.25945 18.0801 5.10461 15.5152L4.5 5.5" />
    <path d="M3 5.5H21M16.0557 5.5L15.3731 4.09173C14.9196 3.15626 14.6928 2.68852 14.3017 2.39681C14.215 2.3321 14.1231 2.27454 14.027 2.2247C13.5939 2 13.0741 2 12.0345 2C10.9688 2 10.436 2 9.99568 2.23412C9.8981 2.28601 9.80498 2.3459 9.71729 2.41317C9.32164 2.7167 9.10063 3.20155 8.65861 4.17126L8.05292 5.5" />
    <path d="M9.5 16.5L9.5 10.5" />
    <path d="M14.5 16.5L14.5 10.5" />
  </Stroke>
);

/* Auto-allocate (lightning bolt — the "do it for me" action) */
/* Hugeicons: FlashIcon */
export const ZapIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M5.22576 11.3294L12.224 2.34651C12.7713 1.64397 13.7972 2.08124 13.7972 3.01707V9.96994C13.7972 10.5305 14.1995 10.985 14.6958 10.985H18.0996C18.8729 10.985 19.2851 12.0149 18.7742 12.6706L11.776 21.6535C11.2287 22.356 10.2028 21.9188 10.2028 20.9829V14.0301C10.2028 13.4695 9.80048 13.015 9.3042 13.015H5.90035C5.12711 13.015 4.71494 11.9851 5.22576 11.3294Z" />
  </Stroke>
);

/* On hold / locked */
/* Hugeicons: LockIcon */
export const LockIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z" />
    <path d="M12 13C13.1046 13 14 12.1046 14 11C14 9.89543 13.1046 9 12 9C10.8954 9 10 9.89543 10 11C10 12.1046 10.8954 13 12 13ZM12 13L12 16" />
  </Stroke>
);

/* Paused / on hold (the row-status badge's marker) */
export const PauseIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M9 5.5V18.5" />
    <path d="M15 5.5V18.5" />
  </Stroke>
);

/* A slot not yet filled (the Unallocated row-status badge's marker) */
export const CircleDashedIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="9" pathLength="8" stroke-dasharray="0.5 0.5" />
  </Stroke>
);

/* Location / place */
/* Hugeicons: Location01Icon */
export const MapPinIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M13.6177 21.367C13.1841 21.773 12.6044 22 12.0011 22C11.3978 22 10.8182 21.773 10.3845 21.367C6.41302 17.626 1.09076 13.4469 3.68627 7.37966C5.08963 4.09916 8.45834 2 12.0011 2C15.5439 2 18.9126 4.09916 20.316 7.37966C22.9082 13.4393 17.599 17.6389 13.6177 21.367Z" />
    <path d="M15.5 11C15.5 12.933 13.933 14.5 12 14.5C10.067 14.5 8.5 12.933 8.5 11C8.5 9.067 10.067 7.5 12 7.5C13.933 7.5 15.5 9.067 15.5 11Z" />
  </Stroke>
);

/* Calendar / date */
/* Hugeicons: Calendar03Icon */
export const CalendarIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16 2V6M8 2V6" />
    <path d="M13 4H11C7.22876 4 5.34315 4 4.17157 5.17157C3 6.34315 3 8.22876 3 12V14C3 17.7712 3 19.6569 4.17157 20.8284C5.34315 22 7.22876 22 11 22H13C16.7712 22 18.6569 22 19.8284 20.8284C21 19.6569 21 17.7712 21 14V12C21 8.22876 21 6.34315 19.8284 5.17157C18.6569 4 16.7712 4 13 4Z" />
    <path d="M3 10H21" />
    <path d="M12.1258 14H12.0008M12.1258 18H12.0008M7.625 14H7.5M7.625 18H7.5M16.625 14H16.5M12.2508 14C12.2508 14.1381 12.1389 14.25 12.0008 14.25C11.8628 14.25 11.7508 14.1381 11.7508 14C11.7508 13.8619 11.8628 13.75 12.0008 13.75C12.1389 13.75 12.2508 13.8619 12.2508 14ZM12.2508 18C12.2508 18.1381 12.1389 18.25 12.0008 18.25C11.8628 18.25 11.7508 18.1381 11.7508 18C11.7508 17.8619 11.8628 17.75 12.0008 17.75C12.1389 17.75 12.2508 17.8619 12.2508 18ZM7.75 14C7.75 14.1381 7.63807 14.25 7.5 14.25C7.36193 14.25 7.25 14.1381 7.25 14C7.25 13.8619 7.36193 13.75 7.5 13.75C7.63807 13.75 7.75 13.8619 7.75 14ZM7.75 18C7.75 18.1381 7.63807 18.25 7.5 18.25C7.36193 18.25 7.25 18.1381 7.25 18C7.25 17.8619 7.36193 17.75 7.5 17.75C7.63807 17.75 7.75 17.8619 7.75 18ZM16.75 14C16.75 14.1381 16.6381 14.25 16.5 14.25C16.3619 14.25 16.25 14.1381 16.25 14C16.25 13.8619 16.3619 13.75 16.5 13.75C16.6381 13.75 16.75 13.8619 16.75 14Z" />
  </Stroke>
);

/* Cancel / dismiss */
/* Hugeicons: CancelCircleIcon */
export const XCircleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" />
    <path d="M14.9994 15L9 9M9.00064 15L15 9" />
  </Stroke>
);

/* Duplicate / make a copy */
/* Hugeicons: Copy01Icon */
export const CopyIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M9 15C9 12.1716 9 10.7574 9.87868 9.87868C10.7574 9 12.1716 9 15 9L16 9C18.8284 9 20.2426 9 21.1213 9.87868C22 10.7574 22 12.1716 22 15V16C22 18.8284 22 20.2426 21.1213 21.1213C20.2426 22 18.8284 22 16 22H15C12.1716 22 10.7574 22 9.87868 21.1213C9 20.2426 9 18.8284 9 16L9 15Z" />
    <path d="M16.9999 9C16.9975 6.04291 16.9528 4.51121 16.092 3.46243C15.9258 3.25989 15.7401 3.07418 15.5376 2.90796C14.4312 2 12.7875 2 9.5 2C6.21252 2 4.56878 2 3.46243 2.90796C3.25989 3.07417 3.07418 3.25989 2.90796 3.46243C2 4.56878 2 6.21252 2 9.5C2 12.7875 2 14.4312 2.90796 15.5376C3.07417 15.7401 3.25989 15.9258 3.46243 16.092C4.51121 16.9528 6.04291 16.9975 9 16.9999" />
  </Stroke>
);

/* Filter funnel (the filter bar's Add-filter pill). Not a Hugeicons glyph:
   this is the ui-standards site's own funnel path (feather "filter"),
   copied so the pill matches the spec exactly. */
export const FilterIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
  </Stroke>
);

/* Indeterminate dash (BareCheckbox's tri-state glyph) */
/* Hugeicons: MinusSignIcon */
export const MinusIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M20 12L4 12" />
  </Stroke>
);

/* Clear / remove */
/* Hugeicons: MinusSignCircleIcon */
export const MinusCircleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16 12H8" />
    <circle cx="12" cy="12" r="10" />
  </Stroke>
);

/* Comment / note (the table comment cell's popover trigger) */
/* Hugeicons: Comment01Icon */
export const MessageSquareIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M8 13.5H16M8 8.5H12" />
    <path d="M6.09881 19C4.7987 18.8721 3.82475 18.4816 3.17157 17.8284C2 16.6569 2 14.7712 2 11V10.5C2 6.72876 2 4.84315 3.17157 3.67157C4.34315 2.5 6.22876 2.5 10 2.5H14C17.7712 2.5 19.6569 2.5 20.8284 3.67157C22 4.84315 22 6.72876 22 10.5V11C22 14.7712 22 16.6569 20.8284 17.8284C19.6569 19 17.7712 19 14 19C13.4395 19.0125 12.9931 19.0551 12.5546 19.155C11.3562 19.4309 10.2465 20.0441 9.14987 20.5789C7.58729 21.3408 6.806 21.7218 6.31569 21.3651C5.37769 20.6665 6.29454 18.5019 6.5 17.5" />
  </Stroke>
);

/* Exclamation-in-circle (the error Alert's icon) */
/* Hugeicons: AlertCircleIcon */
export const AlertCircleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 8V12" />
    <path d="M12.125 15.75H12M12.25 15.75C12.25 15.8881 12.1381 16 12 16C11.8619 16 11.75 15.8881 11.75 15.75C11.75 15.6119 11.8619 15.5 12 15.5C12.1381 15.5 12.25 15.6119 12.25 15.75Z" />
  </Stroke>
);

/* Info marker (the current app's InfoIcon) */
/* Hugeicons: InformationCircleIcon */
export const InfoIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16V12" />
    <path d="M12.125 8.25H12M12.25 8.25C12.25 8.11193 12.1381 8 12 8C11.8619 8 11.75 8.11193 11.75 8.25C11.75 8.38807 11.8619 8.5 12 8.5C12.1381 8.5 12.25 8.38807 12.25 8.25Z" />
  </Stroke>
);

/**
 * --- Navigation icons (from the current app; added as the menu bar needs
 * them) ---
 */

/* Inventory */
/* Hugeicons: PackageProcessIcon */
export const StockIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M11 22C10.1818 22 9.40019 21.6698 7.83693 21.0095C3.94564 19.3657 2 18.5438 2 17.1613C2 16.7742 2 10.0645 2 7M11 22L11 11.3548M11 22C11.3404 22 11.6463 21.9428 12 21.8285M20 7V11.5" />
    <path d="M18 18.0005L18.9056 17.0949M22 18C22 15.7909 20.2091 14 18 14C15.7909 14 14 15.7909 14 18C14 20.2091 15.7909 22 18 22C20.2091 22 22 20.2091 22 18Z" />
    <path d="M7.32592 9.69138L4.40472 8.27785C2.80157 7.5021 2 7.11423 2 6.5C2 5.88577 2.80157 5.4979 4.40472 4.72215L7.32592 3.30862C9.12883 2.43621 10.0303 2 11 2C11.9697 2 12.8712 2.4362 14.6741 3.30862L17.5953 4.72215C19.1984 5.4979 20 5.88577 20 6.5C20 7.11423 19.1984 7.5021 17.5953 8.27785L14.6741 9.69138C12.8712 10.5638 11.9697 11 11 11C10.0303 11 9.12883 10.5638 7.32592 9.69138Z" />
    <path d="M5 12L7 13" />
    <path d="M16 4L6 9" />
  </Stroke>
);

/* Distribution */
/* Hugeicons: DeliveryTruck02Icon */
export const TruckIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M19.5 17.5C19.5 18.8807 18.3807 20 17 20C15.6193 20 14.5 18.8807 14.5 17.5C14.5 16.1193 15.6193 15 17 15C18.3807 15 19.5 16.1193 19.5 17.5Z" />
    <path d="M9.5 17.5C9.5 18.8807 8.38071 20 7 20C5.61929 20 4.5 18.8807 4.5 17.5C4.5 16.1193 5.61929 15 7 15C8.38071 15 9.5 16.1193 9.5 17.5Z" />
    <path d="M14.5 17.5H9.5M2 4H12C13.4142 4 14.1213 4 14.5607 4.43934C15 4.87868 15 5.58579 15 7V15.5M15.5 6.5H17.3014C18.1311 6.5 18.5459 6.5 18.8898 6.6947C19.2336 6.8894 19.4471 7.2451 19.8739 7.95651L21.5725 10.7875C21.7849 11.1415 21.8911 11.3186 21.9456 11.5151C22 11.7116 22 11.918 22 12.331V15C22 15.9346 22 16.4019 21.799 16.75C21.6674 16.978 21.478 17.1674 21.25 17.299C20.9019 17.5 20.4346 17.5 19.5 17.5M2 13V15C2 15.9346 2 16.4019 2.20096 16.75C2.33261 16.978 2.52197 17.1674 2.75 17.299C3.09808 17.5 3.56538 17.5 4.5 17.5" />
    <path d="M2 7H8M2 10H6" />
  </Stroke>
);

/* Dispensary */
/* Hugeicons: UserMultipleIcon */
export const CustomersIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16 21C15.7668 18.0685 13.3422 15.7477 10.3085 15.5521L9.49999 15.5C9.21121 15.5076 8.94209 15.5178 8.68816 15.5298C5.68124 15.6723 3.23089 18.0974 3 21" />
    <path d="M12.75 9.75C12.75 11.5449 11.2949 13 9.5 13C7.70508 13 6.25 11.5449 6.25 9.75C6.25 7.95507 7.70508 6.5 9.5 6.5C11.2949 6.5 12.75 7.95507 12.75 9.75Z" />
    <path d="M21 17.501C20.7709 14.6314 18.4541 12.2748 15.5 11.9961" />
    <path d="M15.9877 9C16.8965 8.42434 17.5001 7.40788 17.5001 6.25C17.5001 4.45507 16.0496 3 14.2602 3C13.3811 3 12.5838 3.35121 12.0001 3.92139" />
  </Stroke>
);

/* Cold chain */
/* Hugeicons: ThermometerColdIcon */
export const ThermometerIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17.5 22C19.7091 22 21.5 20.2091 21.5 18C21.5 16.9335 21.0827 15.9646 20.4024 15.2475C19.8957 14.7134 19.6423 14.4463 19.5712 14.2679C19.5 14.0895 19.5 13.8535 19.5 13.3815V4C19.5 2.89543 18.6046 2 17.5 2C16.3954 2 15.5 2.89543 15.5 4V13.3815C15.5 13.8535 15.5 14.0895 15.4288 14.2679C15.3577 14.4463 15.1043 14.7134 14.5976 15.2475C13.9173 15.9646 13.5 16.9335 13.5 18C13.5 20.2091 15.2909 22 17.5 22Z" />
    <path d="M9.04545 5V8.65625M9.04545 8.65625V14.3438M9.04545 8.65625L11.0909 6.625M9.04545 8.65625L7 6.625M9.04545 14.3438L9.04546 18M9.04545 14.3438L7 16.375M9.04545 14.3438L11.0909 16.375M4.13636 9.46875L6.18182 11.5M6.18182 11.5L4.13636 13.5312M6.18182 11.5H11.5M6.18182 11.5H2.5" />
  </Stroke>
);

/* Reports-page category headings (spec ui-standards/conventions.md → icons):
   bar chart (Stock & Items) and ReplenishmentIcon (Replenishment, also used
   for the primary nav section); Distribution and Programs/Other reuse
   TruckIcon and FileIcon. */
/* Hugeicons: BarChartIcon */
export const BarIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M14 6V18C14 18.46499 14 18.69748 13.9489 18.88823C13.8102 19.40587 13.4059 19.81019 12.8882 19.94889C12.6975 20 12.465 20 12 20C11.535 20 11.3025 20 11.1118 19.94889C10.5941 19.81019 10.1898 19.40587 10.0511 18.88823C10 18.69748 10 18.46499 10 18V6C10 5.535 10 5.3025 10.0511 5.1118C10.1898 4.5941 10.5941 4.1898 11.1118 4.0511C11.3025 4 11.535 4 12 4C12.465 4 12.6975 4 12.8882 4.0511C13.4059 4.1898 13.8102 4.5941 13.9489 5.1118C14 5.3025 14 5.535 14 6Z" />
    <path d="M21 16V18C21 18.46499 21 18.69748 20.9489 18.88823C20.8102 19.40587 20.4059 19.81019 19.8882 19.94889C19.6975 20 19.465 20 19 20C18.535 20 18.3025 20 18.1118 19.94889C17.5941 19.81019 17.1898 19.40587 17.0511 18.88823C17 18.69748 17 18.46499 17 18V16C17 15.53501 17 15.30252 17.0511 15.11177C17.1898 14.59413 17.5941 14.18981 18.1118 14.05111C18.3025 14 18.535 14 19 14C19.465 14 19.6975 14 19.8882 14.05111C20.4059 14.18981 20.8102 14.59413 20.9489 15.11177C21 15.30252 21 15.53501 21 16Z" />
    <path d="M7 12V18C7 18.46499 7 18.69748 6.94889 18.88823C6.81019 19.40587 6.40587 19.81019 5.88823 19.94889C5.69748 20 5.46499 20 5 20C4.53501 20 4.30252 20 4.11177 19.94889C3.59413 19.81019 3.18981 19.40587 3.05111 18.88823C3 18.69748 3 18.46499 3 18V12C3 11.535 3 11.3025 3.05111 11.1118C3.18981 10.5941 3.59413 10.1898 4.11177 10.0511C4.30252 10 4.53501 10 5 10C5.46499 10 5.69748 10 5.88823 10.0511C6.40587 10.1898 6.81019 10.5941 6.94889 11.1118C7 11.3025 7 11.535 7 12Z" />
  </Stroke>
);

/* Hugeicons: PackageOpenIcon */
export const ReplenishmentIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12 22C11.1818 22 10.4002 21.6646 8.83693 20.9939C4.94564 19.3243 3 18.4895 3 17.0853L3 7.7475M12 22C12.8182 22 13.5998 21.6646 15.1631 20.9939C19.0544 19.3243 21 18.4895 21 17.0853V7.7475M12 22L12 12.1707M21 7.7475C21 8.35125 20.1984 8.7325 18.5953 9.495L15.6741 10.8844C13.8712 11.7419 12.9697 12.1707 12 12.1707M21 7.7475C21 7.14376 20.1984 6.7625 18.5953 6M3 7.7475C3 8.35125 3.80157 8.7325 5.40472 9.495L8.32592 10.8844C10.1288 11.7419 11.0303 12.1707 12 12.1707M3 7.7475C3 7.14376 3.80157 6.7625 5.40472 6M6.33203 13.311L8.32591 14.2594" />
    <path d="M12 2V4M16 3L14.5 5M8 3L9.5 5" />
  </Stroke>
);

/* Programs */
/* Hugeicons: File01Icon */
export const FileIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M8 17L16 17" />
    <path d="M8 13L12 13" />
    <path d="M13 2.5V3C13 5.8284 13 7.2426 13.8787 8.1213C14.7574 9 16.1716 9 19 9H19.5M20 10.6569V14C20 17.77124 20 19.65685 18.8284 20.82843C17.6569 22 15.7712 22 12 22C8.22877 22 6.34315 22 5.17157 20.82843C4 19.65686 4 17.77124 4 14L4 9.4558C4 6.2108 4 4.5883 4.88607 3.4893C5.06508 3.2673 5.26731 3.0651 5.48933 2.8861C6.58831 2 8.21082 2 11.4558 2C12.1614 2 12.5141 2 12.8372 2.114C12.9044 2.1377 12.9702 2.165 13.0345 2.1957C13.3436 2.3436 13.593 2.593 14.0919 3.0919L18.8284 7.8284C19.4065 8.4065 19.6955 8.6955 19.8478 9.0631C20 9.4306 20 9.8394 20 10.6569Z" />
  </Stroke>
);

/* Daily Tallies */
/* Hugeicons: Clock01Icon */
export const ClockIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 8V12L14 14" />
  </Stroke>
);

/* Reports */
/* Hugeicons: PieChartIcon */
export const ReportsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M20.5 15.8278C17.9985 21.756 9.86407 23.4835 5.20143 18.8641C0.629484 14.3347 2.04493 6.12883 8.05653 3.5" />
    <path d="M17.6831 12.5C19.5708 12.5 20.5146 12.5 21.1241 11.655C21.1469 11.6234 21.1848 11.5667 21.2052 11.5336C21.7527 10.6471 21.4705 9.966 20.9063 8.60378C20.3946 7.36853 19.6447 6.24615 18.6993 5.30073C17.7538 4.35531 16.6315 3.60536 15.3962 3.0937C14.034 2.52946 13.3529 2.24733 12.4664 2.79477C12.4333 2.81523 12.3766 2.85309 12.345 2.87587C11.5 3.4854 11.5 4.42922 11.5 6.31686V8.42748C11.5 10.3473 11.5 11.3072 12.0964 11.9036C12.6928 12.5 13.6527 12.5 15.5725 12.5H17.6831Z" />
  </Stroke>
);

/* Catalogue */
/* Hugeicons: CatalogueIcon */
export const CatalogueIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M14.5 17.5V7.5H7.5001C5.1431 7.5 3.9646 7.5 3.23237 8.23222C2.50013 8.96445 2.50012 10.1429 2.5001 12.5L2.50006 16.5C2.50004 18.857 2.50003 20.0355 3.23226 20.7678C3.9645 21.5 5.14302 21.5 7.50006 21.5H10.5C12.3856 21.5 13.3284 21.5 13.9142 20.9142C14.5 20.3284 14.5 19.3856 14.5 17.5Z" />
    <path d="M14.4999 16.5H16.4999C18.8569 16.5 20.0355 16.5 20.7677 15.7678C21.4999 15.0355 21.4999 13.857 21.4999 11.5V7.5C21.4999 5.14298 21.4999 3.96447 20.7677 3.23223C20.0355 2.5 18.8569 2.5 16.4999 2.5H9.50006L9.5002 7.5" />
    <path d="M5.50006 12.5H9.00006M5.50006 16.5H11.5001" />
    <path d="M9.50006 2.5L14.5001 7.5" />
  </Stroke>
);

// Group-by-item toggle (Stock list) — GroupItemsIcon shows while the list is
// UNgrouped (the action on offer is "group"); UngroupItemsIcon shows while
// grouped (the action on offer is "ungroup"). Same four corner-dots + inner
// bars; GroupItemsIcon adds the connecting frame, UngroupItemsIcon omits it.
/* Hugeicons: GroupItemsIcon */
export const GroupItemsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M6 4C6 5.10457 5.10457 6 4 6C2.89543 6 2 5.10457 2 4C2 2.89543 2.89543 2 4 2C5.10457 2 6 2.89543 6 4Z" />
    <path d="M22 4C22 5.10457 21.1046 6 20 6C18.8954 6 18 5.10457 18 4C18 2.89543 18.8954 2 20 2C21.1046 2 22 2.89543 22 4Z" />
    <path d="M22 20C22 21.1046 21.1046 22 20 22C18.8954 22 18 21.1046 18 20C18 18.8954 18.8954 18 20 18C21.1046 18 22 18.8954 22 20Z" />
    <path d="M6 20C6 21.1046 5.10457 22 4 22C2.89543 22 2 21.1046 2 20C2 18.8954 2.89543 18 4 18C5.10457 18 6 18.8954 6 20Z" />
    <path d="M20 6V18M18 20H6M18 4H6M4 6V18" />
    <path d="M16.5 9C16.5 8.53406 16.5 8.30109 16.4239 8.11732C16.3224 7.87229 16.1277 7.67761 15.8827 7.57612C15.6989 7.5 15.4659 7.5 15 7.5H9C8.53406 7.5 8.30109 7.5 8.11732 7.57612C7.87229 7.67761 7.67761 7.87229 7.57612 8.11732C7.5 8.30109 7.5 8.53406 7.5 9C7.5 9.46594 7.5 9.69891 7.57612 9.88268C7.67761 10.1277 7.87229 10.3224 8.11732 10.4239C8.30109 10.5 8.53406 10.5 9 10.5H15C15.4659 10.5 15.6989 10.5 15.8827 10.4239C16.1277 10.3224 16.3224 10.1277 16.4239 9.88268C16.5 9.69891 16.5 9.46594 16.5 9Z" />
    <path d="M16.5 15C16.5 14.5341 16.5 14.3011 16.4239 14.1173C16.3224 13.8723 16.1277 13.6776 15.8827 13.5761C15.6989 13.5 15.4659 13.5 15 13.5H9C8.53406 13.5 8.30109 13.5 8.11732 13.5761C7.87229 13.6776 7.67761 13.8723 7.57612 14.1173C7.5 14.3011 7.5 14.5341 7.5 15C7.5 15.4659 7.5 15.6989 7.57612 15.8827C7.67761 16.1277 7.87229 16.3224 8.11732 16.4239C8.30109 16.5 8.53406 16.5 9 16.5H15C15.4659 16.5 15.6989 16.5 15.8827 16.4239C16.1277 16.3224 16.3224 16.1277 16.4239 15.8827C16.5 15.6989 16.5 15.4659 16.5 15Z" />
  </Stroke>
);

/* Hugeicons: UngroupItemsIcon */
export const UngroupItemsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M6 4C6 5.10457 5.10457 6 4 6C2.89543 6 2 5.10457 2 4C2 2.89543 2.89543 2 4 2C5.10457 2 6 2.89543 6 4Z" />
    <path d="M22 4C22 5.10457 21.1046 6 20 6C18.8954 6 18 5.10457 18 4C18 2.89543 18.8954 2 20 2C21.1046 2 22 2.89543 22 4Z" />
    <path d="M22 20C22 21.1046 21.1046 22 20 22C18.8954 22 18 21.1046 18 20C18 18.8954 18.8954 18 20 18C21.1046 18 22 18.8954 22 20Z" />
    <path d="M6 20C6 21.1046 5.10457 22 4 22C2.89543 22 2 21.1046 2 20C2 18.8954 2.89543 18 4 18C5.10457 18 6 18.8954 6 20Z" />
    <path d="M16.5 9C16.5 8.53406 16.5 8.30109 16.4239 8.11732C16.3224 7.87229 16.1277 7.67761 15.8827 7.57612C15.6989 7.5 15.4659 7.5 15 7.5H9C8.53406 7.5 8.30109 7.5 8.11732 7.57612C7.87229 7.67761 7.67761 7.87229 7.57612 8.11732C7.5 8.30109 7.5 8.53406 7.5 9C7.5 9.46594 7.5 9.69891 7.57612 9.88268C7.67761 10.1277 7.87229 10.3224 8.11732 10.4239C8.30109 10.5 8.53406 10.5 9 10.5H15C15.4659 10.5 15.6989 10.5 15.8827 10.4239C16.1277 10.3224 16.3224 10.1277 16.4239 9.88268C16.5 9.69891 16.5 9.46594 16.5 9Z" />
    <path d="M16.5 15C16.5 14.5341 16.5 14.3011 16.4239 14.1173C16.3224 13.8723 16.1277 13.6776 15.8827 13.5761C15.6989 13.5 15.4659 13.5 15 13.5H9C8.53406 13.5 8.30109 13.5 8.11732 13.5761C7.87229 13.6776 7.67761 13.8723 7.57612 14.1173C7.5 14.3011 7.5 14.5341 7.5 15C7.5 15.4659 7.5 15.6989 7.57612 15.8827C7.67761 16.1277 7.87229 16.3224 8.11732 16.4239C8.30109 16.5 8.53406 16.5 9 16.5H15C15.4659 16.5 15.6989 16.5 15.8827 16.4239C16.1277 16.3224 16.3224 16.1277 16.4239 15.8827C16.5 15.6989 16.5 15.4659 16.5 15Z" />
  </Stroke>
);

/* Manage */
/* Hugeicons: Settings04Icon */
export const SlidersIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" />
    <path d="M10 15.5C10 16.3284 9.32843 17 8.5 17C7.67157 17 7 16.3284 7 15.5C7 14.6716 7.67157 14 8.5 14C9.32843 14 10 14.6716 10 15.5Z" />
    <path d="M17 8.5C17 7.67157 16.3284 7 15.5 7C14.6716 7 14 7.67157 14 8.5C14 9.32843 14.6716 10 15.5 10C16.3284 10 17 9.32843 17 8.5Z" />
    <path d="M8.5 14V7" />
    <path d="M15.5 10V17" />
  </Stroke>
);

/* Settings */
/* Hugeicons: Settings01Icon */
export const SettingsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path
      d="M21.3175 7.14139L20.8239 6.28479C20.4506 5.63696 20.264 5.31305 19.9464 5.18388C19.6288 5.05472 19.2696 5.15664 18.5513 5.36048L17.3311 5.70418C16.8725 5.80994 16.3913 5.74994 15.9726 5.53479L15.6357 5.34042C15.2766 5.11043 15.0004 4.77133 14.8475 4.37274L14.5136 3.37536C14.294 2.71534 14.1842 2.38533 13.9228 2.19657C13.6615 2.00781 13.3143 2.00781 12.6199 2.00781H11.5051C10.8108 2.00781 10.4636 2.00781 10.2022 2.19657C9.94085 2.38533 9.83106 2.71534 9.61149 3.37536L9.27753 4.37274C9.12465 4.77133 8.84845 5.11043 8.48937 5.34042L8.15249 5.53479C7.73374 5.74994 7.25259 5.80994 6.79398 5.70418L5.57375 5.36048C4.85541 5.15664 4.49625 5.05472 4.17867 5.18388C3.86109 5.31305 3.67445 5.63696 3.30115 6.28479L2.80757 7.14139C2.45766 7.74864 2.2827 8.05227 2.31666 8.37549C2.35061 8.69871 2.58483 8.95918 3.05326 9.48012L4.0843 10.6328C4.3363 10.9518 4.51521 11.5078 4.51521 12.0077C4.51521 12.5078 4.33636 13.0636 4.08433 13.3827L3.05326 14.5354C2.58483 15.0564 2.35062 15.3168 2.31666 15.6401C2.2827 15.9633 2.45766 16.2669 2.80757 16.8741L3.30114 17.7307C3.67443 18.3785 3.86109 18.7025 4.17867 18.8316C4.49625 18.9608 4.85542 18.8589 5.57377 18.655L6.79394 18.3113C7.25263 18.2055 7.73387 18.2656 8.15267 18.4808L8.4895 18.6752C8.84851 18.9052 9.12464 19.2442 9.2775 19.6428L9.61149 20.6403C9.83106 21.3003 9.94085 21.6303 10.2022 21.8191C10.4636 22.0078 10.8108 22.0078 11.5051 22.0078H12.6199C13.3143 22.0078 13.6615 22.0078 13.9228 21.8191C14.1842 21.6303 14.294 21.3003 14.5136 20.6403L14.8476 19.6428C15.0004 19.2442 15.2765 18.9052 15.6356 18.6752L15.9724 18.4808C16.3912 18.2656 16.8724 18.2055 17.3311 18.3113L18.5513 18.655C19.2696 18.8589 19.6288 18.9608 19.9464 18.8316C20.264 18.7025 20.4506 18.3785 20.8239 17.7307L21.3175 16.8741C21.6674 16.2669 21.8423 15.9633 21.8084 15.6401C21.7744 15.3168 21.5402 15.0564 21.0718 14.5354L20.0407 13.3827C19.7887 13.0636 19.6098 12.5078 19.6098 12.0077C19.6098 11.5078 19.7888 10.9518 20.0407 10.6328L21.0718 9.48012C21.5402 8.95918 21.7744 8.69871 21.8084 8.37549C21.8423 8.05227 21.6674 7.74864 21.3175 7.14139Z"
      stroke-linecap="round"
    />
    <path d="M15.5195 12C15.5195 13.933 13.9525 15.5 12.0195 15.5C10.0865 15.5 8.51953 13.933 8.51953 12C8.51953 10.067 10.0865 8.5 12.0195 8.5C13.9525 8.5 15.5195 10.067 15.5195 12Z" />
  </Stroke>
);

/* Sync */
/* Hugeicons: ReloadIcon */
/*
 * The app's one sync glyph — the two-arrow reload ring, not a broadcast mark
 * (issue #1087). Sync is a round trip the user can ask for again, which is what
 * this shape says; the former LiveStreaming02Icon said "broadcasting", a thing
 * sync is not, and it read as a wifi symbol at 16px.
 *
 * It also earns its in-flight animation for free: a reload ring ROTATES, the
 * universal "working" idiom, where the broadcast arcs needed a bespoke fade the
 * shape did not motivate. The footer's sync cell spins it while a run is in
 * flight (SyncStatus.module.css).
 */
export const SyncIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M15.1667 0.999756L15.7646 2.11753C16.1689 2.87322 16.371 3.25107 16.2374 3.41289C16.1037 3.57471 15.6635 3.44402 14.7831 3.18264C13.9029 2.92131 12.9684 2.78071 12 2.78071C6.75329 2.78071 2.5 6.90822 2.5 11.9998C2.5 13.6789 2.96262 15.2533 3.77093 16.6093" />
    <path d="M8.83333 22.9998L8.23536 21.882C7.83108 21.1263 7.62894 20.7484 7.7626 20.5866C7.89627 20.4248 8.33649 20.5555 9.21689 20.8169C10.0971 21.0782 11.0316 21.2188 12 21.2188C17.2467 21.2188 21.5 17.0913 21.5 11.9998C21.5 10.3206 21.0374 8.74623 20.2291 7.39023" />
  </Stroke>
);

/* Help */
/* Hugeicons: HelpCircleIcon */
export const HelpIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.5 9.5C9.5 8.11929 10.6193 7 12 7C13.3807 7 14.5 8.11929 14.5 9.5C14.5 10.3569 14.0689 11.1131 13.4117 11.5636C12.7283 12.0319 12 12.6716 12 13.5" />
    <path d="M12.125 16.75H12M12.25 16.75C12.25 16.8881 12.1381 17 12 17C11.8619 17 11.75 16.8881 11.75 16.75C11.75 16.6119 11.8619 16.5 12 16.5C12.1381 16.5 12.25 16.6119 12.25 16.75Z" />
  </Stroke>
);

/* Hamburger — opens the nav overlay below the docked-menu-bar breakpoint. */
/* Hugeicons: Menu01Icon */
export const MenuIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M4 5L20 5" />
    <path d="M4 12L20 12" />
    <path d="M4 19L20 19" />
  </Stroke>
);

/* --- Footer icons (from the current app) ------------------------------- */

/* Store / home */
/* Hugeicons: Home07Icon */
export const HomeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12.8924 2.80982L21.4876 9.59547C21.8112 9.85095 22 10.2405 22 10.6528C22 11.3969 21.3969 12 20.6528 12H20V15.5C20 18.3284 20 19.7426 19.1213 20.6213C18.2426 21.5 16.8284 21.5 14 21.5H10C7.17157 21.5 5.75736 21.5 4.87868 20.6213C4 19.7426 4 18.3284 4 15.5V12H3.34716C2.60315 12 2 11.3969 2 10.6528C2 10.2405 2.1888 9.85095 2.5124 9.59547L11.1076 2.80982C11.3617 2.60915 11.6761 2.5 12 2.5C12.3239 2.5 12.6383 2.60915 12.8924 2.80982Z" />
    <path d="M14.5 21.5V17C14.5 16.0654 14.5 15.5981 14.299 15.25C14.1674 15.022 13.978 14.8326 13.75 14.701C13.4019 14.5 12.9346 14.5 12 14.5C11.0654 14.5 10.5981 14.5 10.25 14.701C10.022 14.8326 9.83261 15.022 9.70096 15.25C9.5 15.5981 9.5 16.0654 9.5 17V21.5" />
  </Stroke>
);

/* Hugeicons: PencilEdit01Icon */
export const EditIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M15.2141 5.98239L16.6158 4.58063C17.39 3.80646 18.6452 3.80646 19.4194 4.58063C20.1935 5.3548 20.1935 6.60998 19.4194 7.38415L18.0176 8.78591M15.2141 5.98239L6.98023 14.2163C5.93493 15.2616 5.41226 15.7842 5.05637 16.4211C4.70047 17.058 4.3424 18.5619 4 20C5.43809 19.6576 6.94199 19.2995 7.57889 18.9436C8.21579 18.5877 8.73844 18.0651 9.78375 17.0198L18.0176 8.78591M15.2141 5.98239L18.0176 8.78591" />
    <path d="M11 20H17" />
  </Stroke>
);

/* Hugeicons: MoreHorizontalIcon — a "More actions" trigger. */
export const MoreHorizontalIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" stroke-width="2.5" {...props}>
    <path d="M11.9959 12H12.0049" />
    <path d="M17.9998 12H18.0088" />
    <path d="M5.99981 12H6.00879" />
  </Stroke>
);

/* Hugeicons: UserSquareIcon */
export const UserIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M4.69141 20.7066C5.51196 18.1017 8.10493 16.18 11.0037 16.0379C11.3163 16.0226 11.6475 16.0097 12.0029 16L12.998 16.0663C15.924 16.2614 18.494 18.1152 19.3109 20.7066" />
    <path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" />
    <path d="M14.9961 10C14.9961 11.6569 13.6529 13 11.9961 13C10.3392 13 8.99609 11.6569 8.99609 10C8.99609 8.34315 10.3392 7 11.9961 7C13.6529 7 14.9961 8.34315 14.9961 10Z" />
  </Stroke>
);

/* Envelope — the user popup's email row. */
export const MailIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M2.5 7.5C2.5 5.84315 3.84315 4.5 5.5 4.5H18.5C20.1569 4.5 21.5 5.84315 21.5 7.5V16.5C21.5 18.1569 20.1569 19.5 18.5 19.5H5.5C3.84315 19.5 2.5 18.1569 2.5 16.5V7.5Z" />
    <path d="M3.5 8L10.2 12.4C11.3 13.1 12.7 13.1 13.8 12.4L20.5 8" />
  </Stroke>
);

/* Power symbol — the logout action (the current app's PowerIcon). */
export const PowerIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12 2.5V11.5" />
    <path d="M6.34 6.34A8 8 0 1 0 17.66 6.34" />
  </Stroke>
);

/* Hugeicons: Globe02Icon */
export const TranslateIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" />
    <path d="M21 15H3" />
    <path d="M21 9H3" />
  </Stroke>
);

/* Central server indicator (sync status) */
/* Hugeicons: CentralizedIcon */
export const CentralIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M11.9998 7C9.23833 7 6.99976 9.23857 6.99976 12C6.99976 14.7614 9.23833 17 11.9998 17C14.7612 17 16.9998 14.7614 16.9998 12C16.9998 9.23858 14.7612 7 11.9998 7Z" />
    <path d="M17.7364 6.26337L21.4998 2.5M17.7364 6.26337C17.2968 5.82377 17.5831 4.02148 17.6964 3M17.7364 6.26337C18.176 6.70297 19.9783 6.41666 20.9998 6.30336" />
    <path d="M6.26313 17.7366L2.49976 21.5M6.26313 17.7366C5.82352 17.297 4.02124 17.5833 2.99976 17.6966M6.26313 17.7366C6.70273 18.1762 6.41641 19.9785 6.30312 21" />
    <path d="M17.7364 17.7366L21.4998 21.5M17.7364 17.7366C18.176 17.297 19.9783 17.5833 20.9998 17.6966M17.7364 17.7366C17.2968 18.1762 17.5831 19.9785 17.6964 21" />
    <path d="M6.26313 6.26337L2.49976 2.5M6.26313 6.26337C6.70273 5.82377 6.41641 4.02148 6.30312 3M6.26313 6.26337C5.82352 6.70297 4.02124 6.41666 2.99976 6.30336" />
  </Stroke>
);

/*
 * Directional (points forward). The current app wraps it in RtlFlipIcon;
 * here `data-flip-rtl` + the global [dir='rtl'] rule in index.css mirror it.
 */
/* Hugeicons: ArrowRight02Icon */
export const ArrowRightIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M18.5 12L4.99997 12" />
    <path d="M13 18C13 18 19 13.5811 19 12C19 10.4188 13 6 13 6" />
  </Stroke>
);

/*
 * Opens on another site, in a new tab: an arrow out of a box (the tenders
 * prototype's "Open on Health Supply Hub"). Not UploadIcon, which reads as
 * sending something again. Points up and to the inline end, so RTL mirrors it.
 */
export const ExternalLinkIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M13.5 4H20v6.5" />
    <path d="M20 4l-9 9" />
    <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Stroke>
);

/* Points back, to the inline start: mirrors in RTL like ArrowRight. */
/* Hugeicons: ArrowLeft02Icon */
export const ArrowLeftIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M5.5 12L19 12" />
    <path d="M11 18C11 18 5 13.5811 5 12C5 10.4188 11 6 11 6" />
  </Stroke>
);

/* Pagination pager arrows — data-flip-rtl mirrors them in RTL. */
/* Hugeicons: ArrowLeft01Icon */
export const NavigateBeforeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M15 6C15 6 9.00001 10.4189 9 12C8.99999 13.5812 15 18 15 18" />
  </Stroke>
);

/* Hugeicons: ArrowRight01Icon */
export const NavigateNextIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" data-flip-rtl="" {...props}>
    <path d="M9.00005 6C9.00005 6 15 10.4189 15 12C15 13.5812 9 18 9 18" />
  </Stroke>
);

/*
 * Full screen: corner arrows out (maximise) / in (minimise). Used by the
 * DataTable full-screen toggle.
 */
/* Hugeicons: ArrowExpand01Icon */
export const MaximiseIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16.4999 3.26621C17.3443 3.25421 20.1408 2.67328 20.7337 3.26621C21.3266 3.85913 20.7457 6.65559 20.7337 7.5M20.5059 3.49097L13.5021 10.4961" />
    <path d="M3.26636 16.5001C3.25436 17.3445 2.67343 20.141 3.26636 20.7339C3.85928 21.3268 6.65574 20.7459 7.50015 20.7339M10.502 13.4976L3.49824 20.5027" />
  </Stroke>
);

/* Hugeicons: ArrowShrink01Icon */
export const MinimiseIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M6.5023 10.7365C7.34671 10.7485 10.1432 11.3294 10.7361 10.7365C11.329 10.1436 10.7481 7.34708 10.7361 6.50267M13.2685 17.5027C13.2565 16.6583 12.6756 13.8618 13.2685 13.2689C13.8614 12.676 16.6579 13.2569 17.5023 13.2689M20.9991 21.001L13.6102 13.6188M10.3691 10.3763L2.99998 2.99902" />
  </Stroke>
);

/* Columns with a settings cog — the table's "edit columns" control (issue
   #572), distinct from the plain Columns3 glyph so it doesn't read as the
   card/grid view switch. */
/* Hugeicons: ColumnsThreeCog */
export const Columns3CogIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M20 17.5C20 18.8807 18.8807 20 17.5 20M20 17.5C20 16.1193 18.8807 15 17.5 15M20 17.5H21.5M17.5 20C16.1193 20 15 18.8807 15 17.5M17.5 20V21.5M15 17.5C15 16.1193 16.1193 15 17.5 15M15 17.5H13.5M17.5 15V13.5M19.2678 15.7322L20.3284 14.6716M15.7322 19.2678L14.6716 20.3284M19.2678 19.2678L20.3284 20.3284M15.7322 15.7322L14.6716 14.6716" />
    <path d="M20.4993 10.5C20.4912 6.91543 20.3921 5.02814 19.182 3.81802C17.864 2.5 15.7426 2.5 11.5 2.5C7.25736 2.5 5.13604 2.5 3.81802 3.81802C2.5 5.13604 2.5 7.25736 2.5 11.5C2.5 15.7426 2.5 17.864 3.81802 19.182C5.02814 20.3921 6.91543 20.4912 10.5 20.4993" />
    <path d="M8.5 3V20" />
    <path d="M14.5 3V10.5" />
  </Stroke>
);

/**
 * Two horizontal transfer arrows — the table settings' "reset column order".
 */
/* Hugeicons: ArrowDataTransferHorizontal */
export const TransferHorizontalIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M19 9H6.65856C5.65277 9 5.14987 9 5.02472 8.69134C4.89957 8.38268 5.25517 8.01942 5.96637 7.29289L8.21091 5" />
    <path d="M5 15H17.3414C18.3472 15 18.8501 15 18.9753 15.3087C19.1004 15.6173 18.7448 15.9806 18.0336 16.7071L15.7891 19" />
  </Stroke>
);

/* Single circular reload arrow — the table settings' "reset column sizes". */
/* Hugeicons: Refresh01 */
export const ReloadIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M20.4879 15C19.2524 18.4956 15.9187 21 12 21C7.02943 21 3 16.9706 3 12C3 7.02943 7.02943 3 12 3C15.7292 3 18.9286 5.26806 20.2941 8.5" />
    <path d="M15 9H18C19.4142 9 20.1213 9 20.5607 8.56066C21 8.12132 21 7.41421 21 6V3" />
  </Stroke>
);

/* Double circular refresh arrows — the table settings' "reset table to
   defaults" (its button renders it red). */
/* Hugeicons: Refresh03 */
export const RefreshIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M20.9451 13C20.9814 12.6717 21 12.338 21 12C21 7.02944 16.9706 3 12 3C9.17273 3 6.64996 4.30367 5 6.34267M3.05493 11C3.01863 11.3283 3 11.662 3 12C3 16.9706 7.02944 21 12 21C14.8273 21 17.35 19.6963 19 17.6573" />
    <path d="M8 7H7C5.58579 7 4.87868 7 4.43934 6.56066C4 6.12132 4 5.41421 4 4V3" />
    <path d="M16 17H17C18.4142 17 19.1213 17 19.5607 17.4393C20 17.8787 20 18.5858 20 20V21" />
  </Stroke>
);

/* Push-pin — the table settings' "reset pinned columns". */
/* Hugeicons: Pin */
export const PinIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M3 21L8 16" />
    <path d="M13.2585 18.8714C9.51516 18.0215 5.97844 14.4848 5.12853 10.7415C4.99399 10.1489 4.92672 9.85266 5.12161 9.37197C5.3165 8.89129 5.55457 8.74255 6.03071 8.44509C7.10705 7.77265 8.27254 7.55888 9.48209 7.66586C11.1793 7.81598 12.0279 7.89104 12.4512 7.67048C12.8746 7.44991 13.1622 6.93417 13.7376 5.90269L14.4664 4.59604C14.9465 3.73528 15.1866 3.3049 15.7513 3.10202C16.316 2.89913 16.6558 3.02199 17.3355 3.26771C18.9249 3.84236 20.1576 5.07505 20.7323 6.66449C20.978 7.34417 21.1009 7.68401 20.898 8.2487C20.6951 8.8134 20.2647 9.05346 19.4039 9.53358L18.0672 10.2792C17.0376 10.8534 16.5229 11.1406 16.3024 11.568C16.0819 11.9955 16.162 12.8256 16.3221 14.4859C16.4399 15.7068 16.2369 16.88 15.5555 17.9697C15.2577 18.4458 15.1088 18.6839 14.6283 18.8786C14.1477 19.0733 13.8513 19.006 13.2585 18.8714Z" />
  </Stroke>
);

/* Three horizontal lines — the table settings' "toggle density". */
/* Hugeicons: Menu01 */
export const MenuLinesIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M4 5L20 5" />
    <path d="M4 12L20 12" />
    <path d="M4 19L20 19" />
  </Stroke>
);

// Column-visibility toggle in the Columns panel (ui-standards § tables → column
// management): shown = eye, hidden = eye with a slash. The <input> stays the
// accessible control (visually hidden); these are decorative. Paths are the
// spec's own eye / eye-off SVGs.
export const EyeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M21.544 11.045C21.848 11.4713 22 11.6845 22 12C22 12.3155 21.848 12.5287 21.544 12.955C20.1779 14.8706 16.6892 19 12 19C7.31078 19 3.8221 14.8706 2.45604 12.955C2.15201 12.5287 2 12.3155 2 12C2 11.6845 2.15201 11.4713 2.45604 11.045C3.8221 9.12944 7.31078 5 12 5C16.6892 5 20.1779 9.12944 21.544 11.045Z" />
    <path d="M15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12Z" />
  </Stroke>
);

export const EyeOffIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M6.43385 17.48047C4.22009 16.10951 2.93281 14.13543 2.31858 12.9661C2.10621 12.5618 2.00003 12.3597 2 11.9918C1.99997 11.6239 2.10584 11.4223 2.3176 11.019C3.32862 9.0934 6.16702 4.9805 11.9669 4.9805C14.2454 4.9805 16.0669 5.6152 17.5 6.5028" />
    <path d="M9.87868 14.12132C9.33579 13.5784 9 12.8284 9 12C9 10.3431 10.3431 9 12 9C12.8284 9 13.5784 9.3358 14.1213 9.8787" />
    <path d="M2 22L22 2" />
    <path d="M10 18.85153C10.5934 18.94745 11.224 19 11.8936 19C17.7747 19 20.6528 14.94615 21.6779 13.0483C21.8927 12.6508 22 12.452 22 12.0894C22 11.7267 21.8921 11.5273 21.6765 11.1283C21.3678 10.5572 20.8916 9.7915 20.2167 9" />
  </Stroke>
);

// Pin-a-column-to-the-edge toggles in the Columns panel (ui-standards §
// tables): a small card with a solid bar docked to the left / right edge.
// Physical left/right (TanStack pinning is physical, not logical), so no RTL
// flip. The spec's own pin SVGs; the docked bar is a filled rect, the frame
// stroked.
export const PinLeftIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 16 16" stroke-width="1.3" {...props}>
    <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
    <path d="M6 3.5v9" />
    <rect
      x="2.7"
      y="4.2"
      width="2.6"
      height="7.6"
      rx="0.7"
      fill="currentColor"
      stroke="none"
    />
  </Stroke>
);

export const PinRightIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 16 16" stroke-width="1.3" {...props}>
    <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
    <path d="M10 3.5v9" />
    <rect
      x="10.7"
      y="4.2"
      width="2.6"
      height="7.6"
      rx="0.7"
      fill="currentColor"
      stroke="none"
    />
  </Stroke>
);

// Card/grid view — the "switch to cards" control (2×2 grid).
/* Hugeicons: GridViewIcon */
export const CardViewIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M3.88884 9.66294C4.39329 10 5.09552 10 6.49998 10C7.90445 10 8.60668 10 9.11113 9.66294C9.32951 9.51702 9.51701 9.32952 9.66292 9.11114C9.99998 8.60669 9.99998 7.90446 9.99998 6.5C9.99998 5.09554 9.99998 4.39331 9.66292 3.88886C9.51701 3.67048 9.32951 3.48298 9.11113 3.33706C8.60668 3 7.90445 3 6.49998 3C5.09552 3 4.39329 3 3.88884 3.33706C3.67046 3.48298 3.48296 3.67048 3.33705 3.88886C2.99998 4.39331 2.99998 5.09554 2.99998 6.5C2.99998 7.90446 2.99998 8.60669 3.33705 9.11114C3.48296 9.32952 3.67046 9.51702 3.88884 9.66294Z" />
    <path d="M14.8888 9.66294C15.3933 10 16.0955 10 17.5 10C18.9044 10 19.6067 10 20.1111 9.66294C20.3295 9.51702 20.517 9.32952 20.6629 9.11114C21 8.60669 21 7.90446 21 6.5C21 5.09554 21 4.39331 20.6629 3.88886C20.517 3.67048 20.3295 3.48298 20.1111 3.33706C19.6067 3 18.9044 3 17.5 3C16.0955 3 15.3933 3 14.8888 3.33706C14.6705 3.48298 14.483 3.67048 14.337 3.88886C14 4.39331 14 5.09554 14 6.5C14 7.90446 14 8.60669 14.337 9.11114C14.483 9.32952 14.6705 9.51702 14.8888 9.66294Z" />
    <path d="M3.88884 20.6629C4.39329 21 5.09552 21 6.49998 21C7.90445 21 8.60668 21 9.11113 20.6629C9.32951 20.517 9.51701 20.3295 9.66292 20.1111C9.99998 19.6067 9.99998 18.9045 9.99998 17.5C9.99998 16.0955 9.99998 15.3933 9.66292 14.8889C9.51701 14.6705 9.32951 14.483 9.11113 14.3371C8.60668 14 7.90445 14 6.49998 14C5.09552 14 4.39329 14 3.88884 14.3371C3.67046 14.483 3.48296 14.6705 3.33705 14.8889C2.99998 15.3933 2.99998 16.0955 2.99998 17.5C2.99998 18.9045 2.99998 19.6067 3.33705 20.1111C3.48296 20.3295 3.67046 20.517 3.88884 20.6629Z" />
    <path d="M14.8888 20.6629C15.3933 21 16.0955 21 17.5 21C18.9044 21 19.6067 21 20.1111 20.6629C20.3295 20.517 20.517 20.3295 20.6629 20.1111C21 19.6067 21 18.9045 21 17.5C21 16.0955 21 15.3933 20.6629 14.8889C20.517 14.6705 20.3295 14.483 20.1111 14.3371C19.6067 14 18.9044 14 17.5 14C16.0955 14 15.3933 14 14.8888 14.3371C14.6705 14.483 14.483 14.6705 14.337 14.8889C14 15.3933 14 16.0955 14 17.5C14 18.9045 14 19.6067 14.337 20.1111C14.483 20.3295 14.6705 20.517 14.8888 20.6629Z" />
  </Stroke>
);

/*
 * "Nothing here" - the empty-state icon for the DataTable. A file outline with
 * a diagonal slash Hugeicons: FileNotFoundIcon
 */
export const NothingHereIcon = (props: IconProps) => (
  <Stroke {...props} viewBox="0 0 24 24">
    <path d="M2 22L22 2" />
    <path d="M19.8478 9.0631C20 9.4306 20 9.8394 20 10.6569V14C20 17.77124 20 19.65685 18.8284 20.82843C17.6569 22 15.7712 22 12 22C9.33333 22 7.60948 22 6.41421 21.58579M4.41421 19.58579C4 18.39052 4 16.66667 4 14L4 9.4558C4 6.2108 4 4.5883 4.88607 3.4893C5.06508 3.2673 5.26731 3.0651 5.48933 2.8861C6.58831 2 8.21082 2 11.4558 2C12.1614 2 12.5141 2 12.8372 2.114C12.9044 2.1377 12.9702 2.165 13.0345 2.1957C13.3436 2.3436 13.593 2.593 14.0919 3.0919L17.5 6.5" />
    <path d="M13 2.5L13 3.2513C13 6.0797 13 7.4939 13.8787 8.3726C14.1785 8.6724 14.5406 8.8699 15 9" />
  </Stroke>
);

/* Barcode scan: a barcode inside viewfinder corners — the scan affordances
   (spec/barcode-scanning ui-surface § R1). Drawn in the Hugeicons stroke
   style; the package isn't a dependency, so there is no glyph to copy. */
export const ScanIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M3 8V6.5C3 4.567 4.567 3 6.5 3H8" />
    <path d="M16 3H17.5C19.433 3 21 4.567 21 6.5V8" />
    <path d="M21 16V17.5C21 19.433 19.433 21 17.5 21H16" />
    <path d="M8 21H6.5C4.567 21 3 19.433 3 17.5V16" />
    <path d="M7 8V16M10 8V16M13 8V13M13 15.5V16M16.5 8V16" />
  </Stroke>
);

/* The Configure index (#3326): one picture per page, named for the picture. */
/* Hugeicons: LifebuoyIcon */
export const LifebuoyIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C16.9706 3 21 7.02944 21 12Z" />
    <path d="M17 12C17 14.7614 14.7614 17 12 17C9.23858 17 7 14.7614 7 12C7 9.23858 9.23858 7 12 7C14.7614 7 17 9.23858 17 12Z" />
    <path d="M12 7V3M12 17V21M17 12H21M7 12H3" />
    <path d="M14.8965 3.47625C15.63 2.57541 16.7478 2 18 2C20.2091 2 22 3.79086 22 6C22 7.25222 21.4246 8.37005 20.5238 9.1035M20.5238 14.8965C21.4246 15.63 22 16.7478 22 18C22 20.2091 20.2091 22 18 22C16.7478 22 15.63 21.4246 14.8965 20.5238M9.1035 20.5238C8.37005 21.4246 7.25222 22 6 22C3.79086 22 2 20.2091 2 18C2 16.7478 2.57541 15.63 3.47625 14.8965M3.47625 9.1035C2.57541 8.37005 2 7.25222 2 6C2 3.79086 3.79086 2 6 2C7.25222 2 8.37005 2.57541 9.1035 3.47625" />
  </Stroke>
);

/* Hugeicons: Configuration01Icon */
export const ServerSettingsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M11.0297 16.454L5.55948 21.9243C3.75747 22.3748 2.1252 20.7425 2.5757 18.9405L8.04596 13.4703C8.04596 11.1532 8.04596 9.99464 8.65176 9.1923C8.81916 8.97058 9.01655 8.7732 9.23826 8.60579C10.0406 8 11.1991 8 13.5162 8L11.5665 11.0995C11.2358 11.6251 11.3163 12.3101 11.7598 12.7447C12.1943 13.1706 12.8636 13.2442 13.3803 12.923L16.5 10.9838C16.5 13.3009 16.5 14.4594 15.8942 15.2617C15.7268 15.4835 15.5294 15.6808 15.3077 15.8482C14.5054 16.454 13.3468 16.454 11.0297 16.454Z" />
    <path d="M4.28901 12.7637C4.24184 12.2592 4.24184 11.7408 4.28901 11.2362C4.31055 11.0057 4.26446 10.7726 4.14378 10.5751L3.22001 9.06302C2.93252 8.59243 2.92636 8.00197 3.20399 7.52549L3.8228 6.46343C4.097 5.99282 4.60468 5.7079 5.14909 5.71909L6.87878 5.75464C7.11363 5.75946 7.34126 5.67946 7.53079 5.54065C7.98278 5.20964 8.47081 4.92495 8.98789 4.69357C9.19938 4.59894 9.37969 4.44384 9.49215 4.24122L10.3078 2.77184C10.5722 2.29547 11.074 2 11.6187 2H12.8812C13.4259 2 13.9277 2.29548 14.1921 2.77185L15.0077 4.24121C15.1202 4.44384 15.3005 4.59894 15.512 4.69357C16.029 4.92492 16.517 5.20959 16.969 5.54057C17.1586 5.67937 17.3862 5.75937 17.621 5.75454L19.3509 5.71895C19.8953 5.70775 20.403 5.99268 20.6772 6.46329L21.296 7.52533C21.5736 8.00182 21.5675 8.59228 21.28 9.06287L20.3562 10.575C20.2355 10.7725 20.1894 11.0056 20.211 11.2361C20.2582 11.7408 20.2582 12.2592 20.211 12.7639C20.1894 12.9944 20.2355 13.2275 20.3562 13.4251L21.2799 14.937C21.5674 15.4076 21.5735 15.998 21.2959 16.4745L20.6771 17.5366C20.4029 18.0072 19.8952 18.2921 19.3508 18.2809L17.6212 18.2453C17.3864 18.2405 17.1587 18.3205 16.9692 18.4593C16.5172 18.7903 16.0291 19.075 15.512 19.3064C15.3005 19.4011 15.1202 19.5562 15.0077 19.7588L14.1921 21.2281C13.9277 21.7045 13.4259 22 12.8812 22H11.6187C11.074 22 10.5722 21.7045 10.3078 21.2282" />
  </Stroke>
);

/* Hugeicons: GlobalIcon */
export const GlobeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" />
    <path d="M20 5.69899C19.0653 5.76636 17.8681 6.12824 17.0379 7.20277C15.5385 9.14361 14.039 9.30556 13.0394 8.65861C11.5399 7.6882 12.8 6.11636 11.0401 5.26215C9.89313 4.70542 9.73321 3.19045 10.3716 2" />
    <path d="M2 11C2.7625 11.6621 3.83046 12.2682 5.08874 12.2682C7.68843 12.2682 8.20837 12.7649 8.20837 14.7518C8.20837 16.7387 8.20837 16.7387 8.72831 18.2288C9.06651 19.1981 9.18472 20.1674 8.5106 21" />
    <path d="M22 13.4523C21.1129 12.9411 20 12.7308 18.8734 13.5405C16.7177 15.0898 15.2314 13.806 14.5619 15.0889C13.5765 16.9775 17.0957 17.5711 14 22" />
  </Stroke>
);

/* Hugeicons: Store01Icon */
export const StoreIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M3.50002 10V15C3.50002 17.8284 3.50002 19.2426 4.37869 20.1213C5.25737 21 6.67159 21 9.50002 21H14.5C17.3284 21 18.7427 21 19.6213 20.1213C20.5 19.2426 20.5 17.8284 20.5 15V10" />
    <path d="M17 7.50184C17 8.88255 15.8807 9.99997 14.5 9.99997C13.1193 9.99997 12 8.88068 12 7.49997C12 8.88068 10.8807 9.99997 9.50002 9.99997C8.1193 9.99997 7.00002 8.88068 7.00002 7.49997C7.00002 8.88068 5.82655 9.99997 4.37901 9.99997C3.59984 9.99997 2.90008 9.67567 2.42 9.16087C1.59462 8.2758 2.12561 6.97403 2.81448 5.98842L3.20202 5.45851C4.08386 4.2527 4.52478 3.6498 5.16493 3.32494C5.80508 3.00008 6.55201 3.00018 8.04587 3.00038L15.9551 3.00143C17.4485 3.00163 18.1952 3.00173 18.8351 3.32658C19.475 3.65143 19.9158 4.25414 20.7974 5.45957L21.1855 5.99029C21.8744 6.97589 22.4054 8.27766 21.58 9.16273C21.0999 9.67754 20.4002 10.0018 19.621 10.0018C18.1734 10.0018 17 8.88255 17 7.50184Z" />
    <path d="M14.9971 17C14.3133 17.6072 13.2247 18 11.9985 18C10.7723 18 9.68376 17.6072 9 17" />
  </Stroke>
);

/* Hugeicons: ListSettingIcon */
export const ListSettingsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M3.75 2.75H19.75M3.75 8.75H19.75M3.75 14.75H8.75" />
    <path d="M15.7367 13.75L16.2499 12.25L16.7631 13.75M15.75 19.7085L16.2499 21.25L16.75 19.7085M18.5444 14.8171L20.2499 14.5L19.0793 15.75M13.4207 17.75L12.25 19L13.9326 18.6553M19.0793 17.75L20.25 19.0001L18.5754 18.6455M13.9762 14.7929L12.2501 14.5001L13.4207 15.75M19.25 16.75C19.25 18.4069 17.9069 19.75 16.25 19.75C14.5931 19.75 13.25 18.4069 13.25 16.75C13.25 15.0931 14.5931 13.75 16.25 13.75C17.9069 13.75 19.25 15.0931 19.25 16.75Z" />
  </Stroke>
);

/* Hugeicons: ToggleOnIcon */
export const ToggleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M19 12C19 13.6569 17.6569 15 16 15C14.3431 15 13 13.6569 13 12C13 10.3431 14.3431 9 16 9C17.6569 9 19 10.3431 19 12Z" />
    <path d="M16 6H8C4.68629 6 2 8.68629 2 12C2 15.3137 4.68629 18 8 18H16C19.3137 18 22 15.3137 22 12C22 8.68629 19.3137 6 16 6Z" />
  </Stroke>
);

/* Hugeicons: InputTextIcon */
export const TextInputIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16 6H8C5.17157 6 3.75736 6 2.87868 6.87868C2 7.75736 2 9.17157 2 12C2 14.8284 2 16.2426 2.87868 17.1213C3.75736 18 5.17157 18 8 18H16C18.8284 18 20.2426 18 21.1213 17.1213C22 16.2426 22 14.8284 22 12C22 9.17157 22 7.75736 21.1213 6.87868C20.2426 6 18.8284 6 16 6Z" />
    <path d="M5 15L6.49694 9.38649C6.55771 9.15858 6.76412 9 7 9C7.23588 9 7.44229 9.15858 7.50307 9.38649L9 15M6 13H8" />
    <path d="M13.5 9H12V12H13.5C14.3284 12 15 11.3284 15 10.5C15 9.67157 14.3284 9 13.5 9Z" />
    <path d="M13.5 12H12V15H13.5C14.3284 15 15 14.3284 15 13.5C15 12.6716 14.3284 12 13.5 12Z" />
  </Stroke>
);

/* Hugeicons: PuzzleIcon */
export const PuzzleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12.828 6.00096C12.9388 5.68791 12.999 5.35099 12.999 5C12.999 3.34315 11.6559 2 9.99904 2C8.34219 2 6.99904 3.34315 6.99904 5C6.99904 5.35099 7.05932 5.68791 7.17008 6.00096C4.88532 6.0093 3.66601 6.09039 2.87772 6.87868C2.08951 7.66689 2.00836 8.88603 2 11.1704C2.31251 11.06 2.64876 11 2.99904 11C4.6559 11 5.99904 12.3431 5.99904 14C5.99904 15.6569 4.6559 17 2.99904 17C2.64876 17 2.31251 16.94 2 16.8296C2.00836 19.114 2.08951 20.3331 2.87772 21.1213C3.66593 21.9095 4.88508 21.9907 7.16941 21.999C7.05908 21.6865 6.99904 21.3503 6.99904 21C6.99904 19.3431 8.34219 18 9.99904 18C11.6559 18 12.999 19.3431 12.999 21C12.999 21.3503 12.939 21.6865 12.8287 21.999C15.113 21.9907 16.3322 21.9095 17.1204 21.1213C17.9086 20.333 17.9897 19.1137 17.9981 16.829C18.3111 16.9397 18.648 17 18.999 17C20.6559 17 21.999 15.6569 21.999 14C21.999 12.3431 20.6559 11 18.999 11C18.648 11 18.3111 11.0603 17.9981 11.171C17.9897 8.88627 17.9086 7.66697 17.1204 6.87868C16.3321 6.09039 15.1128 6.0093 12.828 6.00096Z" />
  </Stroke>
);

/* Hugeicons: TextSmallcapsIcon */
export const SmallCapsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M10.5714 18H5.42857M8 3V18M8 3C6.81082 3 5.28326 3.12265 4.06709 3.24346C3.55271 3.29456 3.29552 3.32011 3.06788 3.41021C2.59438 3.59763 2.21271 4.00855 2.06906 4.48556C2 4.71489 2 4.97659 2 5.5M8 3C9.18918 3 10.7167 3.12265 11.9329 3.24346C12.4473 3.29456 12.7045 3.32011 12.9321 3.41021C13.4056 3.59763 13.7873 4.00855 13.9309 4.48556C14 4.71489 14 4.97659 14 5.5" />
    <path d="M19.7143 21H16.2857M18 12V21M18 12C17.2072 12 16.1888 12.0818 15.3781 12.1623C15.0351 12.1964 14.8637 12.2134 14.7119 12.2735C14.3963 12.3984 14.1418 12.6724 14.046 12.9904C14 13.1433 14 13.3177 14 13.6667M18 12C18.7928 12 19.8112 12.0818 20.6219 12.1623C20.9649 12.1964 21.1363 12.2134 21.2881 12.2735C21.6037 12.3984 21.8582 12.6724 21.954 12.9904C22 13.1433 22 13.3177 22 13.6667" />
  </Stroke>
);

/* Hugeicons: Activity01Icon */
export const ActivityIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M12 21C7.75736 21 5.63604 21 4.31802 19.682C3 18.364 3 16.2426 3 12C3 7.75736 3 5.63604 4.31802 4.31802C5.63604 3 7.75736 3 12 3C16.2426 3 18.364 3 19.682 4.31802C21 5.63604 21 7.75736 21 12C21 16.2426 21 18.364 19.682 19.682C18.364 21 16.2426 21 12 21Z" />
    <path d="M7 14L9 12C9.40894 11.5911 9.61341 11.3866 9.83398 11.2773C10.2536 11.0693 10.7464 11.0693 11.166 11.2773C11.3866 11.3866 11.5911 11.5911 12 12L12 12C12.4089 12.4089 12.6134 12.6134 12.834 12.7227C13.2536 12.9307 13.7464 12.9307 14.166 12.7227C14.3866 12.6134 14.5911 12.4089 15 12L17 10" />
  </Stroke>
);

/* Hugeicons: Coins01Icon */
export const CoinsIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <ellipse cx="15.5" cy="11" rx="6.5" ry="2" />
    <path d="M22 15.5C22 16.6046 19.0899 17.5 15.5 17.5C11.9101 17.5 9 16.6046 9 15.5" />
    <path d="M22 11V19.8C22 21.015 19.0899 22 15.5 22C11.9101 22 9 21.015 9 19.8V11" />
    <ellipse cx="8.5" cy="4" rx="6.5" ry="2" />
    <path d="M6 11C4.10819 10.7698 2.36991 10.1745 2 9M6 16C4.10819 15.7698 2.36991 15.1745 2 14" />
    <path d="M6 21C4.10819 20.7698 2.36991 20.1745 2 19V4" />
    <path d="M15 6V4" />
  </Stroke>
);

/* Hugeicons: Building03Icon */
export const BuildingIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16 10L18.1494 10.6448C19.5226 11.0568 20.2092 11.2628 20.6046 11.7942C21 12.3256 21 13.0425 21 14.4761V22" />
    <path d="M8 9L11 9M8 13L11 13" />
    <path d="M12 22V19C12 18.0572 12 17.5858 11.7071 17.2929C11.4142 17 10.9428 17 10 17H9C8.05719 17 7.58579 17 7.29289 17.2929C7 17.5858 7 18.0572 7 19V22" />
    <path d="M2 22L22 22" />
    <path d="M3 22V6.71724C3 4.20649 3 2.95111 3.79118 2.32824C4.58237 1.70537 5.74742 2.04355 8.07752 2.7199L13.0775 4.17122C14.4836 4.57937 15.1867 4.78344 15.5933 5.33965C16 5.89587 16 6.65344 16 8.16857V22" />
  </Stroke>
);

/* Hugeicons: StethoscopeIcon */
export const StethoscopeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M13.0014 2C14.1053 2 15.0003 2.93126 15.0003 4.08003C15.0003 5.02915 15.0362 5.87375 14.2692 6.57196C11.7587 8.85732 10.5034 10 9.00027 10C7.49714 10 6.24187 8.85732 3.73133 6.57196C2.96426 5.87369 3.00027 5.029 3.00027 4.07981C3.00027 2.93116 3.8951 2 4.99893 2" />
    <path d="M9 14V17.4998C9 19.9852 11.0149 22.0001 13.5003 22.0001C15.9858 22.0001 18.0007 19.9852 18.0007 17.4998V16" />
    <path d="M14 7L12.6978 10.2556C12.3516 11.121 12.1785 11.5537 11.8887 11.9092C11.5988 12.2648 11.2098 12.5215 10.4319 13.0349L8.9696 14L7.53283 13.0323C6.77221 12.5201 6.39189 12.2639 6.10821 11.9126C5.82452 11.5613 5.65423 11.1356 5.31365 10.2841L4 7" />
    <path d="M21 13C21 14.6569 19.6569 16 18 16C16.3431 16 15 14.6569 15 13C15 11.3431 16.3431 10 18 10C19.6569 10 21 11.3431 21 13Z" />
    <path d="M18.125 13H18M18.25 13C18.25 13.1381 18.1381 13.25 18 13.25C17.8619 13.25 17.75 13.1381 17.75 13C17.75 12.8619 17.8619 12.75 18 12.75C18.1381 12.75 18.25 12.8619 18.25 13Z" />
  </Stroke>
);

/* Hugeicons: FridgeIcon */
export const FridgeIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M13 2H11C8.17157 2 6.75736 2 5.87868 2.87868C5 3.75736 5 5.17157 5 8V16C5 18.8284 5 20.2426 5.87868 21.1213C6.75736 22 8.17157 22 11 22H13C15.8284 22 17.2426 22 18.1213 21.1213C19 20.2426 19 18.8284 19 16V8C19 5.17157 19 3.75736 18.1213 2.87868C17.2426 2 15.8284 2 13 2Z" />
    <path d="M5 11H19" />
    <path d="M9 18L9 15" />
    <path d="M9 7L9 6" />
  </Stroke>
);

/* Hugeicons: BookOpen01Icon */
export const BookOpenIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M7.99978 3.5H6.60021C4.43183 3.5 3.34764 3.5 2.67399 4.17362C2.00034 4.84724 2.00029 5.93144 2.00021 8.09982L2 13.3998C1.99992 15.5684 1.99987 16.6526 2.67353 17.3263C3.34719 18 4.43146 18 6.6 18H8.95042C10.4329 18 11.7092 19.0464 11.9999 20.5V5.5C11.0556 4.24097 9.99989 3.5 7.99978 3.5Z" />
    <path d="M16.0001 3.5H17.3997C19.5681 3.5 20.6523 3.5 21.3259 4.17362C21.9996 4.84724 21.9996 5.93144 21.9997 8.09982L21.9999 13.3998C22 15.5684 22 16.6526 21.3264 17.3263C20.6527 18 19.5684 18 17.3999 18H15.0495C13.567 18 12.2907 19.0464 12 20.5V5.5C12.9443 4.24097 14 3.5 16.0001 3.5Z" />
  </Stroke>
);

/* Hugeicons: InjectionIcon */
export const InjectionIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17 2C17 2.50986 17 2.76479 17.0677 3.00236C17.1049 3.13286 17.157 3.25864 17.223 3.37723C17.3431 3.59309 17.5234 3.77336 17.8839 4.13388L19.8661 6.11612C20.2266 6.47664 20.4069 6.65691 20.6228 6.77701C20.7414 6.84298 20.8671 6.89509 20.9976 6.93228C21.2352 7 21.4901 7 22 7" />
    <path d="M11.6931 7L6.76525 11.9278C5.70048 12.9926 5.1681 13.525 5.0412 14.163C4.98627 14.4391 4.98627 14.7234 5.0412 14.9996C5.1681 15.6376 5.70049 16.17 6.76525 17.2348C7.83001 18.2995 8.3624 18.8319 9.00037 18.9588C9.27655 19.0137 9.56085 19.0137 9.83704 18.9588C10.475 18.8319 11.0074 18.2995 12.0722 17.2348L17 12.3069" />
    <path d="M11 6L18 13" />
    <path d="M8 18.6372L6.83054 19.4725C6.35987 19.8087 6.12454 19.9768 5.86646 19.9971C5.76637 20.005 5.66567 19.9967 5.56824 19.9724C5.31702 19.91 5.11252 19.7055 4.70352 19.2965C4.29453 18.8875 4.09003 18.683 4.02756 18.4318C4.00333 18.3343 3.995 18.2336 4.00288 18.1335C4.0232 17.8755 4.1913 17.6401 4.52749 17.1695L5.36282 16" />
    <path d="M13.5 8L18.5 4M16 10.5L20 5.5" />
    <path d="M4.5 19.5L2 22" />
  </Stroke>
);

/* Hugeicons: ArrowDataTransferVerticalIcon */
export const DataTransferIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M15 19L15 6.65856C15 5.65277 15 5.14987 15.3087 5.02472C15.6173 4.89956 15.9806 5.25517 16.7071 5.96637L19 8.21091" />
    <path d="M9 5L9 17.3414C9 18.3472 9 18.8501 8.69134 18.9753C8.38268 19.1004 8.01942 18.7448 7.29289 18.0336L5 15.7891" />
  </Stroke>
);

/* Hugeicons: UserGroupIcon */
export const UserGroupIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M18.4995 20.5C18.2663 17.5685 15.8417 15.2477 12.808 15.0521L11.9995 15C11.7107 15.0076 11.4416 15.0178 11.1877 15.0298C8.18075 15.1723 5.7304 17.5974 5.49951 20.5" />
    <path d="M15.2495 9.25C15.2495 11.0449 13.7944 12.5 11.9995 12.5C10.2046 12.5 8.74952 11.0449 8.74952 9.25C8.74952 7.45507 10.2046 6 11.9995 6C13.7944 6 15.2495 7.45507 15.2495 9.25Z" />
    <path d="M5.50249 8.5C5.17908 7.99485 4.99158 7.39432 4.99158 6.75C4.99158 4.95507 6.44665 3.5 8.24157 3.5C8.68752 3.5 9.1125 3.58982 9.49939 3.75235" />
    <path d="M18.4963 8.5C18.8197 7.99485 19.0072 7.39432 19.0072 6.75C19.0072 4.95507 17.5521 3.5 15.7572 3.5C15.3113 3.5 14.8863 3.58982 14.4994 3.75235" />
    <path d="M22.0007 17.9996C21.8208 15.7374 19.9995 13.5 17.9995 13" />
    <path d="M1.99927 17.9996C2.17923 15.7374 4.00049 13.5 6.00049 13" />
  </Stroke>
);

/* Hugeicons: Tag01Icon */
export const TagIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M8 2H9.01472C10.241 2 10.8541 2 11.4054 2.22836C11.9567 2.45672 12.3903 2.89027 13.2574 3.75736L21.1262 11.6263C21.6841 12.1867 21.9982 12.9449 22 13.7357L22 13.75L22 13.7643C21.9982 14.5551 21.6841 15.3133 21.1262 15.8737L15.8737 21.1262C15.3133 21.6841 14.5551 21.9982 13.7643 22L13.75 22L13.7357 22C12.9449 21.9982 12.1867 21.6841 11.6263 21.1262L3.75736 13.2574C2.89027 12.3903 2.45672 11.9567 2.22836 11.4054C2 10.8541 2 10.241 2 9.01472V8C2 5.17157 2 3.75736 2.87868 2.87868C3.75736 2 5.17157 2 8 2Z" />
    <path d="M7.5 7.25V7.5M8 7.5C8 7.77614 7.77614 8 7.5 8C7.22386 8 7 7.77614 7 7.5C7 7.22386 7.22386 7 7.5 7C7.77614 7 8 7.22386 8 7.5Z" />
  </Stroke>
);

/* Hugeicons: MedicineBottle01Icon */
export const MedicineBottleIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M9.06845 2H14.9316C15.8529 2 16.3135 2 16.5997 2.29289C17.1334 2.83907 17.1334 5.16093 16.5997 5.70711C16.3135 6 15.8529 6 14.9316 6H9.06845C8.14715 6 7.6865 6 7.40029 5.70711C6.86657 5.16093 6.86657 2.83907 7.40029 2.29289C7.6865 2 8.14715 2 9.06845 2Z" />
    <path d="M8 6C8.16493 6.32986 8.24741 6.49481 8.30606 6.6557C8.61211 7.49515 8.52805 8.42732 8.07678 9.19848C7.99029 9.34628 7.87965 9.49381 7.65836 9.78885L7.25493 10.3268C6.80486 10.9269 6.57983 11.2269 6.41674 11.5556C6.252 11.8877 6.13421 12.241 6.06677 12.6055C6 12.9664 6 13.3414 6 14.0915V16C6 18.8284 6 20.2426 6.87868 21.1213C7.75736 22 9.17157 22 12 22C14.8284 22 16.2426 22 17.1213 21.1213C18 20.2426 18 18.8284 18 16V14.0915C18 13.3414 18 12.9664 17.9332 12.6055C17.8658 12.241 17.748 11.8877 17.5833 11.5556C17.4202 11.2269 17.1951 10.9269 16.7451 10.3268L16.3416 9.78885C16.1204 9.49381 16.0097 9.34628 15.9232 9.19848C15.4719 8.42732 15.3879 7.49515 15.6939 6.6557C15.7526 6.49481 15.8351 6.32987 16 6" />
    <path d="M12 13V18M9.5 15.5L14.5 15.5" />
  </Stroke>
);

/* Hugeicons: WarehouseIcon */
export const WarehouseIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M7 22V14C7 12.1144 7 11.1716 7.58579 10.5858C8.17157 10 9.11438 10 11 10H13C14.8856 10 15.8284 10 16.4142 10.5858C17 11.1716 17 12.1144 17 14V22H7Z" />
    <path d="M7 14H17" />
    <path d="M7 18H17" />
    <path d="M18.1287 5.23204L15.1287 3.39725C13.6056 2.46575 12.8441 2 12 2C11.1559 2 10.3944 2.46575 8.8713 3.39725L5.8713 5.23204C4.46832 6.0901 3.76683 6.51912 3.38341 7.20331C3 7.8875 3 8.71027 3 10.3558V15.9952C3 18.8259 3 20.2412 3.87868 21.1206C4.75736 22 6.17157 22 9 22H15C17.8284 22 19.2426 22 20.1213 21.1206C21 20.2412 21 18.8259 21 15.9952V10.3558C21 8.71027 21 7.8875 20.6166 7.20331C20.2332 6.51912 19.5317 6.0901 18.1287 5.23204Z" />
  </Stroke>
);

/* Hugeicons: CheckListIcon */
export const ChecklistIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M11 6L21 6" />
    <path d="M11 12L21 12" />
    <path d="M11 18L21 18" />
    <path d="M3 7.39286C3 7.39286 4 8.04466 4.5 9C4.5 9 6 5.25 8 4" />
    <path d="M3 18.3929C3 18.3929 4 19.0447 4.5 20C4.5 20 6 16.25 8 15" />
  </Stroke>
);

/* Hugeicons: Note01Icon */
export const NoteIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16.5 2V5M7.5 2V5M12 2V5" />
    <path d="M13 3.5H11C7.70017 3.5 6.05025 3.5 5.02513 4.52513C4 5.55025 4 7.20017 4 10.5V15C4 18.2998 4 19.9497 5.02513 20.9749C6.05025 22 7.70017 22 11 22H13C16.2998 22 17.9497 22 18.9749 20.9749C20 19.9497 20 18.2998 20 15V10.5C20 7.20017 20 5.55025 18.9749 4.52512C17.9497 3.5 16.2998 3.5 13 3.5Z" />
    <path d="M8 15H12M8 11H16" />
  </Stroke>
);

/* Hugeicons: RulerIcon */
export const RulerIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M17.5 10.5L19.5 12.5M14 14L16 16M10.5 17.5L12.5 19.5" />
    <path d="M10.5355 4.67767C11.9002 3.31296 12.5826 2.6306 13.3438 2.3153C14.3587 1.8949 15.4991 1.8949 16.5141 2.3153C17.2753 2.6306 17.9576 3.31296 19.3223 4.67767C20.687 6.04238 21.3694 6.72474 21.6847 7.48594C22.1051 8.50088 22.1051 9.64126 21.6847 10.6562C21.3694 11.4174 20.687 12.0998 19.3223 13.4645L13.4645 19.3223C12.0998 20.687 11.4174 21.3694 10.6562 21.6847C9.64126 22.1051 8.50088 22.1051 7.48594 21.6847C6.72474 21.3694 6.04238 20.687 4.67767 19.3223C3.31296 17.9576 2.6306 17.2753 2.3153 16.5141C1.8949 15.4991 1.8949 14.3587 2.3153 13.3438C2.6306 12.5826 3.31296 11.9002 4.67767 10.5355L10.5355 4.67767Z" />
  </Stroke>
);

/* Hugeicons: ThermometerWarmIcon */
export const ThermometerWarmIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M16.5001 22C18.7092 22 20.5001 20.2091 20.5001 18C20.5001 16.9335 20.0827 15.9646 19.4024 15.2475C18.8957 14.7134 18.6424 14.4463 18.5712 14.2679C18.5001 14.0895 18.5001 13.8535 18.5001 13.3815V4C18.5001 2.89543 17.6046 2 16.5001 2C15.3955 2 14.5001 2.89543 14.5001 4V13.3815C14.5001 13.8535 14.5001 14.0895 14.4289 14.2679C14.3577 14.4463 14.1044 14.7134 13.5977 15.2475C12.9174 15.9646 12.5001 16.9335 12.5001 18C12.5001 20.2091 14.2909 22 16.5001 22Z" />
    <path d="M10.3133 15.8303C8.67792 15.5416 7.36329 14.104 7.20333 12.2607C7.01373 10.076 8.51806 8.14861 10.5634 7.95588C10.883 7.92576 11.197 7.9398 11.5 7.99327M10.2201 4L10.323 5.18677M6.04201 7.57572L5.18359 6.81058M4.611 12.505L3.5 12.6097M6.86776 17.0868L6.15499 18" />
  </Stroke>
);

/* Hugeicons: UserListIcon */
export const UserListIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M18 21.0001C17.713 17.269 14.7289 14.3151 10.995 14.0662L10 13.9999C9.64458 14.0096 9.31335 14.0225 9.00082 14.0378C5.3 14.2192 2.28417 17.3057 2 21.0001" />
    <path d="M18 6.49988H22" />
    <path d="M18 9.99988H22" />
    <path d="M20 13.4999H22" />
    <circle cx="10" cy="6.99988" r="4" />
  </Stroke>
);

/* Hugeicons: HierarchySquare01Icon */
export const HierarchyIcon = (props: IconProps) => (
  <Stroke viewBox="0 0 24 24" {...props}>
    <path d="M14 19.5H13C10.1716 19.5 8.75736 19.5 7.87868 18.6213C7 17.7426 7 16.3284 7 13.5V11.5M7 8V11.5M7 11.5H14" />
    <path d="M14 11.5C14 10.3215 14 9.73223 14.3515 9.36612C14.7029 9 15.2686 9 16.4 9H17.6C18.7314 9 19.2971 9 19.6485 9.36612C20 9.73223 20 10.3215 20 11.5C20 12.6785 20 13.2678 19.6485 13.6339C19.2971 14 18.7314 14 17.6 14H16.4C15.2686 14 14.7029 14 14.3515 13.6339C14 13.2678 14 12.6785 14 11.5Z" />
    <path d="M14 19.5C14 18.3215 14 17.7322 14.3515 17.3661C14.7029 17 15.2686 17 16.4 17H17.6C18.7314 17 19.2971 17 19.6485 17.3661C20 17.7322 20 18.3215 20 19.5C20 20.6785 20 21.2678 19.6485 21.6339C19.2971 22 18.7314 22 17.6 22H16.4C15.2686 22 14.7029 22 14.3515 21.6339C14 21.2678 14 20.6785 14 19.5Z" />
    <path d="M5.28571 2H8.71429C10.7888 2 11 3.10993 11 5C11 6.89007 10.7888 8 8.71429 8H5.28571C3.2112 8 3 6.89007 3 5C3 3.10993 3.2112 2 5.28571 2Z" />
  </Stroke>
);

/*
 * The open-mSupply logo (MSupplyGuy). The FIGURE keeps its own brand gradient
 * (orange → red) exactly like the original; the JAR paints with `currentColor`,
 * so it is the app's text colour on whatever surface the mark sits on. viewBox
 * and paths are the current app's icons/MSupplyGuy, with the three white fills
 * over the figure (cap band, collar, leg swoosh) folded into it as knockouts —
 * see below.
 *
 * The original's keylines are dropped: they were 2-unit strokes in the 206×310
 * user space, so ~1.9px at the login hero's 180px box but 0.36px in the
 * drawer's 3.5rem one — a sub-pixel line the rasteriser can only render as a
 * pale fringe along every edge, which is what read as "pixelated" at drawer
 * size. (Where a stroke IS wanted here, give it `vector-effect`
 * `non-scaling-stroke` so its width is read in rendered pixels instead.)
 *
 * The rest is about the DARK surface (`--surface-chrome` in the drawer,
 * `--bg-login` on the login/initialisation panels):
 *  - The cap band, collar and leg swoosh are CUT OUT of the figure rather than
 *    painted white over it, so they take the surface's own colour — white on a
 *    white rail, near-black on a dark one — the way the mark's other creases
 *    already do. Painted white, they were bright blobs on a dark surface. They
 *    are subpaths of the silhouette's own path under `fill-rule="evenodd"`,
 *    which knocks them out whichever way they wind, and which renders the body
 *    itself pixel-for-pixel identically to the default `nonzero` (checked at
 *    600px). Being holes they can carry no keyline of their own, so their
 *    thinnest parts do still soften at drawer size — that is the price of
 *    following the surface rather than fighting it.
 *  - The figure has no white keyline either. On white it only ate into the
 *    silhouette; on dark it was the grey fringe above. The brand orange carries
 *    enough contrast against both surfaces unaided.
 *  - The jar is `currentColor`, not the original's black, so it inverts with
 *    the theme instead of sinking into a dark surface — and its cross can go
 *    back to being knocked out of it (the original's own construction), since
 *    the hole shows the surface, which by definition contrasts with the text
 *    colour the jar is painted in. That also retires the white keyline the jar
 *    needed while it was black. NOTE that a <button> does not inherit colour;
 *    the drawer's home button sets `color: inherit` for exactly this reason.
 */
export const MSupplyGuyLogo = (props: IconProps) => (
  <svg
    viewBox="3 1 206 310"
    width="1em"
    height="1em"
    aria-hidden="true"
    {...props}
  >
    <linearGradient id="oms-logo-grad" x1="0.5" y1="0" x2="0.5" y2="1">
      <stop offset="0" stop-color="#ff7a0a" />
      <stop offset="1" stop-color="#e83b30" />
    </linearGradient>
    <path
      fill="url(#oms-logo-grad)"
      fill-rule="evenodd"
      d="M101.077,27.0254 C101.077,27.0254,98.3577,24.3318,95.9549,23.5028 C94.3966,22.9662,121.462,13.6851,128.977,2.26597 C129.598,1.31825,132.617,5.90721,132.242,10.8023 C131.92,14.9647,125.838,34.9236,125.838,34.9236 C125.838,34.9236,134.908,35.5635,143.874,33.109 C142.379,37.5913,130.001,47.729,130.001,47.729 C130.001,47.729,140.109,61.3325,140.728,62.2596 C141.347,63.1884,138.92,65.7667,137.686,65.7667 C136.447,65.7667,130.854,90.2388,130.854,91.1676 C130.854,92.0947,119.956,94.7194,119.646,95.6499 C119.337,96.577,131.76,99.3686,141.659,124.727 C141.659,124.727,135.164,142.355,122.482,146.067 C122.482,146.067,102.69,145.757,109.495,129.675 C109.495,129.675,78.2372,124.04,78.5588,125.533 C78.877,127.026,96.9147,132.898,102.252,134.391 C102.868,134.66,102.678,137.487,102.678,137.487 C102.678,137.487,82.9448,142.2,83.7859,142.929 C86.1354,144.959,103.287,142.377,103.85,142.718 C104.417,143.057,104.324,143.677,104.705,144.746 C105.088,145.812,94.3089,151.6,94.8868,153.282 C95.4664,154.966,106.87,148.062,107.694,148.051 C108.518,148.043,111.129,148.008,111.108,148.906 C111.094,149.806,106.414,157.231,107.267,158.084 C108.12,158.937,114.417,150.721,115.27,150.293 C116.125,149.868,118.189,149.813,119.433,150.508 C119.433,151.896,118.791,154.99,119.221,155.31 C121.034,154.457,121.782,152.962,123.275,149.12 C126.475,149.759,143.554,135.033,145.678,124.109 C146.115,123.932,149.105,136.739,149.105,136.739 C149.105,136.739,150.917,132.898,151.772,129.376 C152.115,127.964,177.399,130.303,182.037,130.303 C186.676,130.303,196.86,129.599,203.543,124.293 C204.308,123.682,205.643,123.242,208.161,124.921 C203.752,133.115,161.547,147.41,156.908,148.027 C153.339,151.81,158.589,156.218,157.957,158.53 C152.978,162.002,151.655,166.093,144.935,170.924 C142.625,180.585,138.002,189.62,139.053,190.879 C177.203,201.301,180.254,245.252,177.285,256.626 C176.186,258.766,173.792,259.389,172.875,259.848 C173.922,264.408,170.106,277.815,170.106,277.815 C170.106,277.815,192.031,269.817,207.218,277.805 C201.625,281.768,200.103,285.849,200.103,285.849 C200.103,285.849,188.594,284.399,180.082,286.283 C171.143,288.259,150.914,303.218,124.851,308.3 C120.618,307.829,119.959,305.947,120.43,305.005 C120.898,304.064,125.133,305.005,126.194,303.474 C127.861,301.149,122.591,298.89,121.18,300.208 C138.399,268.501,111.731,244.645,108.01,244.788 C105.563,244.884,108.077,246.688,107.948,247.808 C81.0064,271.04,80.9789,283.07,81.2902,284.306 C81.5981,285.545,27.4679,279.6,27.4679,279.6 C27.4679,279.6,25.9612,290.464,20.3196,294.845 C16.687,297.662,12.8875,303.5,13.0113,306.568 C13.0698,308.113,10.2525,308.957,10.2525,308.957 C9.82246,310.225,8.36906,310.462,7.14785,310.18 C10.7203,288.163,11.3825,284.306,11.6628,279.04 C11.8503,271.604,7.33532,257.679,6.67656,257.586 C6.01781,257.492,5.64114,259.75,5.64114,259.75 C5.64114,259.75,4.04153,260.03,3.66486,259.562 C5.17156,245.543,6.86406,234.91,7.05153,232.842 C30.9526,234.628,40.1701,237.075,50.5228,234.91 C52.6848,231.43,56.6116,211.937,56.6116,211.937 L59.3946,213.176 L62.1775,189.361 L51.357,179.154 C51.357,179.154,68.2921,194.436,97.8744,192.235 C126.583,190.102,143.021,173.879,141.313,159.579 C136.936,166.409,125.572,181.634,94.6494,185.959 C93.0739,186.151,94.13,187.888,92.7523,188.076 C80.265,189.784,55.3973,181.992,48.2627,173.282 C40.2045,163.447,38.2162,143.251,45.4798,129.059 C43.0167,128.309,43.2059,128.808,43.0081,126.584 C42.8052,124.358,56.2126,104.169,75.8911,101.732 C76.7442,101.629,77.1691,95.6499,77.1691,95.6499 C77.1691,95.6499,71.622,90.9543,69.9124,88.1782 C68.3162,85.5862,68.3128,77.1874,68.3128,77.1874 L65.43,79.7485 L60.0138,72.7739 L58.495,74.1964 C58.495,74.1964,46.6769,62.8272,46.4068,60.4037 C45.3662,57.6551,47.0742,36.3099,101.077,27.0254 M80.1412,63.2718 C80.1412,63.2718,98.2597,46.0598,102.79,43.9459 C107.319,41.832,111.545,41.2283,112.752,40.0208 C113.962,38.8134,111.242,33.0755,110.336,33.0755 C109.431,33.0755,100.071,39.7181,98.5607,43.0412 C97.0505,46.3608,78.6328,60.8552,79.2365,62.0644 M83.1612,97.3916 L107.319,104.638 L107.016,106.148 L81.35,101.922 Z M138.419,199.455 C138.419,199.455,116.678,227.537,117.583,228.743 C118.491,229.95,123.022,223.91,124.227,223.007 C125.433,222.102,129.663,222.102,129.663,222.102 C129.663,222.102,139.625,209.116,140.533,209.417 C141.439,209.722,145.364,213.647,145.364,213.647 C145.364,213.647,134.494,223.007,135.098,224.216 C135.703,225.423,138.118,225.423,138.118,225.423 C138.118,225.423,148.686,218.478,149.594,219.08 C150.499,219.685,153.516,222.704,153.516,222.704 C153.516,222.704,145.665,229.348,145.665,230.554 C145.665,231.763,155.327,228.743,155.327,228.743 C155.327,228.743,158.951,233.272,158.046,233.879 C157.141,234.479,153.215,236.294,153.215,236.294 L154.424,238.105 L159.255,237.5 L159.857,240.821 L157.444,242.03 L157.444,244.445 L161.367,244.749 L161.668,248.975 L159.556,248.671 L159.556,251.089 L161.367,251.39 L160.765,255.616 L163.179,255.917 C163.179,255.917,163.786,237.5,161.367,228.44 C158.951,219.383,143.252,200.057,138.419,199.455"
    />
    <path
      fill="currentColor"
      d="M162.933,118.165 C161.551,117.737,159.965,116.153,159.491,114.727 C159.233,113.953,159.231,113.757,159.264,95.4329 L159.297,76.9202 L159.704,76.0617 C160.245,74.9187,161.076,74.0563,162.208,73.4615 C163.093,72.996,163.19,72.9746,164.764,72.8956 C166.365,72.8153,166.408,72.8053,166.784,72.4293 C167.274,71.94,167.399,71.379,167.403,69.673 L167.406,68.3002 L179.666,68.3002 L191.926,68.3002 L191.931,69.6092 C191.939,71.3719,192.064,71.9456,192.547,72.429 C192.937,72.8185,192.966,72.8254,194.574,72.9052 C196.346,72.9931,196.875,73.1521,197.893,73.9019 C198.682,74.4836,199.55,75.6572,199.845,76.5416 C200.098,77.3013,200.101,77.5777,200.068,95.825 L200.035,114.338 L199.628,115.196 C199.091,116.331,198.257,117.199,197.124,117.805 L196.204,118.296 L179.858,118.32 C166.132,118.341,163.419,118.316,162.933,118.165 M182.731,106.78 C183.649,106.208,183.684,106.052,183.731,102.312 L183.774,98.971 L187.116,98.9282 C190.288,98.8876,190.48,98.8713,190.904,98.6069 C191.762,98.0726,191.851,97.764,191.905,95.1417 C191.96,92.5344,191.859,92.0214,191.166,91.357 C190.644,90.8571,190.111,90.788,186.731,90.7818 L183.772,90.7762 L183.73,87.4878 C183.691,84.3982,183.672,84.168,183.411,83.6803 C182.934,82.7891,182.475,82.6669,179.606,82.6669 C177.405,82.6669,177.135,82.6911,176.742,82.9223 C176.184,83.2509,175.847,83.709,175.702,84.3369 C175.638,84.6125,175.584,86.174,175.583,87.807 L175.579,90.7762 L172.61,90.7792 C170.977,90.7809,169.416,90.8345,169.14,90.8984 C168.512,91.0441,168.054,91.381,167.726,91.9389 C167.494,92.3315,167.47,92.6021,167.47,94.8027 C167.47,97.6717,167.592,98.1305,168.484,98.6075 C168.971,98.8685,169.202,98.8879,172.291,98.9269 L175.579,98.9683 L175.585,101.928 C175.591,105.219,175.665,105.836,176.106,106.316 C176.78,107.047,177.198,107.134,179.858,107.095 C182.094,107.061,182.319,107.036,182.731,106.78  M164.353,66.0273 C164.113,65.9078,163.797,65.6478,163.65,65.4496 C163.391,65.0997,163.383,64.9345,163.348,59.8051 C163.307,53.8953,163.311,53.8656,164.201,53.2675 L164.635,52.9757 L179.655,52.9757 L194.676,52.9757 L195.151,53.2986 C196.029,53.8951,196.012,53.7711,196.012,59.6799 L196.012,64.992 L195.38,65.6245 L194.747,66.2569 L179.768,66.2508 C165.926,66.2452,164.755,66.2282,164.353,66.0273"
    />
  </svg>
);
