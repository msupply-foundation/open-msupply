import { authUser } from '../../../auth/authContext';
import { FieldRow } from '../../../ui/elements/inputs/FieldRow';
import { ToggleSwitch } from '../../../ui/elements/inputs/ToggleSwitch';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { LanguageSelector } from '../../../ui/layout/AppShell/LanguageSelector';
import { isDarkMode, setColourScheme } from '../../../ui/styles/colourScheme';
import { changeLanguage, locale, t } from '../../../intl';

/*
 * Display settings (spec/settings/ui-surface.md § Display settings): this
 * user's own display choices, on this device.
 *  - Language: the shared chrome language selector, reused — switching is
 *    immediate, no save step (OMS-REG-SET-01.15; the switch itself is owned
 *    by i18n).
 *  - Dark mode: a personal preference held on this device (OMS-REG-SET-01.21).
 * The server-wide Custom theme and Custom logo are Appearance's
 * (AppearanceSection).
 */
export const DisplaySettingsSection = () => (
  <Stack>
    <FieldRow label={t('button.language')}>
      <LanguageSelector
        language={locale()}
        onSelect={v => void changeLanguage(v, authUser()?.username)}
        testId="settings-language"
      />
    </FieldRow>
    {/*
      The colour scheme is a personal display preference held on this device,
      like the language above — not a store or server setting.
    */}
    <ToggleSwitch
      label={t('heading.dark-mode')}
      checked={isDarkMode()}
      onChange={checked => setColourScheme(checked ? 'dark' : 'light')}
      testId="dark-mode-toggle"
    />
  </Stack>
);
