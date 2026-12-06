import { For, Show, type JSX } from 'solid-js';
import * as DropdownMenu from '@kobalte/core/dropdown-menu';
import { ChevronDownIcon } from '../../icons';
import { usePortalMount } from '../../utils/portalMount';
import { Button, type ButtonProps } from './Button';
import splitStyles from './SplitButton.module.css';
import styles from './MenuButton.module.css';

export interface MenuButtonOption<V extends string = string> {
  value: V;
  label: string;
  /** A leading glyph, so each way in the menu is told apart at a glance. */
  icon?: JSX.Element;
}

export interface MenuButtonProps<V extends string = string> {
  /** The button's own label; the menu names each choice. */
  label: string;
  /** Leading icon for the button. */
  icon?: JSX.Element;
  /** Tone, as on `Button`. Default `primary`. */
  variant?: ButtonProps['variant'];
  options: MenuButtonOption<V>[];
  /** Fired with the picked option's value. */
  onSelect: (value: V) => void;
  /**
   * Disable the button, so the menu can't open. Pair it with `disabledReason`
   * (disable with the reason in place, ui-standards › controls).
   */
  disabled?: boolean;
  /**
   * Why the button is disabled — the `<Button>` contract
   * (kdd/disabled-reason): a press, tap, focus or hover shows it in a bubble
   * beside the button, and it joins the button's description.
   */
  disabledReason?: string;
  /**
   * The id of text beside the button that it is described by: the reason a
   * disabled button gives in place, which the button can't carry itself.
   */
  describedBy?: string;
  /**
   * Test-hook prefix (e2e/TESTIDS.md): `<testId>` on the button and
   * `<testId>-option-<value>` on each menu item, the shape SplitButton's
   * items share.
   */
  testId?: string;
  /**
   * The button's element, for a page that points to it. Its one use is the
   * tender Items tab's empty page, which draws an arrow to its Add items: a
   * recorded one-off (kdd/page-composition), to move into the library when a
   * second screen needs one.
   */
  triggerRef?: (element: HTMLButtonElement) => void;
}

/*
 * Menu button — one button whose press opens a menu of choices, none of them
 * the button's own action: for an action with several ways in, every one named
 * each time it opens (the tender's Add items: from a spreadsheet, from a
 * master list, one at a time). Where one choice is the usual one and the rest
 * are occasional, that is a SplitButton, whose main half runs it.
 *
 * The library's Button is the Kobalte DropdownMenu's trigger, with a caret
 * after its label; the menu is SplitButton's (same surface, rows and
 * highlight, from its stylesheet), so the two can't drift.
 */
export const MenuButton = <V extends string>(
  props: MenuButtonProps<V>
): JSX.Element => {
  // Inside a modal dialog the menu must mount in the dialog, or it opens
  // behind it and takes no clicks (ui/utils/portalMount).
  const portalMount = usePortalMount();
  return (
    <DropdownMenu.Root placement="bottom-end" gutter={4}>
      <DropdownMenu.Trigger
        as={Button}
        ref={props.triggerRef}
        variant={props.variant}
        icon={props.icon}
        disabled={props.disabled}
        disabledReason={props.disabledReason}
        aria-describedby={props.describedBy}
        data-testid={props.testId}
      >
        {props.label}
        <ChevronDownIcon class={styles.caret} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal mount={portalMount?.()}>
        <DropdownMenu.Content class={splitStyles.content}>
          <For each={props.options}>
            {option => (
              <DropdownMenu.Item
                class={splitStyles.item}
                data-testid={
                  props.testId
                    ? `${props.testId}-option-${option.value}`
                    : undefined
                }
                onSelect={() => props.onSelect(option.value)}
              >
                <Show when={option.icon}>
                  {icon => (
                    <span class={styles.optionIcon} aria-hidden="true">
                      {icon()}
                    </span>
                  )}
                </Show>
                {option.label}
              </DropdownMenu.Item>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};
