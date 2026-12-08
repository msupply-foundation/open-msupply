import { createSignal, Show, type JSX } from 'solid-js';
import { Button } from '../../../ui/elements/buttons/Button';
import { LinkButton } from '../../../ui/elements/buttons/LinkButton';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { Text } from '../../../ui/elements/typography/Text';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { HStack } from '../../../ui/layout/Stack/HStack';
import { ExternalLinkIcon, MapPinIcon } from '../../../ui/icons';
import { t, type LocaleKey } from '../../../intl';
import { isAndroid } from '../../../platform';
import {
  geolocationErrorKey,
  hasCoordinates,
  mapUrl,
  roundCoordinate,
} from './storeEditorLogic';

/*
 * The store editor's identity row with its location actions opposite the
 * name and code (spec/settings/rules.md § GPS coordinates, ui-surface § S5):
 *
 *  - "Show on map" opens the coordinates the draft holds on a map outside the
 *    app — the device's maps app on Android, a browser tab elsewhere
 *    (OMS-REG-SET-05.83) — so a capture can be checked before saving.
 *    Exactly 0,0 is indistinguishable from "never recorded", and reads as no
 *    location.
 *  - "Update live location" reads this device's position, rounds it, and
 *    STAGES it into the draft — persisted only by Save, discarded by Cancel.
 *  - A failed "Update live location" shows its reason under the row, at full
 *    width, whether or not coordinates are recorded (OMS-REG-SET-05.82).
 *
 * Nothing reads the device's position until the button is pressed, so opening
 * the editor never prompts for location.
 */
export const StoreGpsBlock = (props: {
  latitude: number;
  longitude: number;
  /** Nothing in the properties can be changed → the capture is blocked. */
  disabled: boolean;
  /** Why, when it is the store-properties permission that is missing. */
  disabledReason?: string | undefined;
  /** Stage a captured position into the draft (OMS-REG-SET-05.32). */
  onCapture: (latitude: number, longitude: number) => void;
  /** The record's identity — name and code — that the actions sit opposite. */
  children: JSX.Element;
}) => {
  const [fetching, setFetching] = createSignal(false);
  const [errorKey, setErrorKey] = createSignal<LocaleKey>();

  // This device's position, through the browser API on every platform. On
  // Android the app runs in the shell's WebView, which asks for the location
  // permission itself and accepts approximate location.
  const capture = () => {
    // Resolved out of props here, in the click itself: the position arrives
    // in a browser callback, outside any tracked scope.
    const stage = props.onCapture;
    setErrorKey(undefined);
    if (!('geolocation' in navigator)) {
      setErrorKey('error.geolocation-not-supported');
      return;
    }
    setFetching(true);
    navigator.geolocation.getCurrentPosition(
      position => {
        setFetching(false);
        stage(
          roundCoordinate(position.coords.latitude),
          roundCoordinate(position.coords.longitude)
        );
      },
      error => {
        setFetching(false);
        setErrorKey(geolocationErrorKey(error.code, window.isSecureContext));
      },
      {
        enableHighAccuracy: true,
        // A bound on the read, unlike the reference client's unbounded call.
        // Without one, a permission prompt the user never answers leaves the
        // button busy forever. The spec already names the timed-out reason
        // (`error.timeout`), so bounding the read is what makes that captured
        // failure reachable rather than dead copy. Generous enough for a first
        // high-accuracy GPS fix on a tablet, which is the slow case.
        timeout: 30_000,
      }
    );
  };

  return (
    <Stack gap="sm">
      {/* Wraps rather than squeezing the name: on a narrow screen the actions
          drop below it. */}
      <HStack align="start" justify="between" gap="md" wrap>
        {props.children}
        <HStack align="center" gap="sm" wrap>
          <Show
            when={hasCoordinates(props.latitude, props.longitude)}
            fallback={
              <Text data-testid="store-editor-no-location">
                {t('label.gps-location-not-recorded')}
              </Text>
            }
          >
            {/* An external link (ui-standards § external link): a new
                context, with the icon saying it leaves the app. */}
            <LinkButton
              href={mapUrl(props.latitude, props.longitude, isAndroid())}
              target="_blank"
              rel="noopener noreferrer"
              variant="secondary"
              icon={<ExternalLinkIcon />}
              iconPosition="end"
              data-testid="store-editor-show-on-map"
            >
              {t('label.show-on-map')}
            </LinkButton>
          </Show>
          <Button
            variant="secondary"
            icon={<MapPinIcon />}
            disabled={props.disabled || !!props.disabledReason}
            disabledReason={props.disabledReason}
            loading={fetching()}
            // Staged into the draft, not saved: Save persists it, Cancel
            // discards it (OMS-REG-SET-05.32).
            onClick={capture}
            data-testid="update-live-location"
          >
            {t('label.update-live-location')}
          </Button>
        </HStack>
      </HStack>
      <Show when={errorKey()}>
        {key => (
          <Alert severity="error" testId="store-editor-geolocation-error">
            {t(key())}
          </Alert>
        )}
      </Show>
    </Stack>
  );
};
