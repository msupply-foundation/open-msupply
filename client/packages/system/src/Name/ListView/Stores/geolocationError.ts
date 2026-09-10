import { LocaleKey } from '@openmsupply-client/common';

/**
 * Error codes rejected by the native side of `@capacitor/geolocation` (v7+,
 * Android implementation built on Ionic's `iongeolocation-android`). See
 * `GeolocationErrors.kt` in the plugin. The bridge hands them to JS as a plain
 * `{ message, code }` object, not a `GeolocationPositionError`.
 */
const NATIVE_CODE = {
  positionUnavailable: 'OS-PLUG-GLOC-0002',
  permissionDenied: 'OS-PLUG-GLOC-0003',
  locationDisabled: 'OS-PLUG-GLOC-0007',
  enableLocationDenied: 'OS-PLUG-GLOC-0009',
  timeout: 'OS-PLUG-GLOC-0010',
  googleServicesResolvable: 'OS-PLUG-GLOC-0014',
  googleServicesError: 'OS-PLUG-GLOC-0015',
  locationSettingsError: 'OS-PLUG-GLOC-0016',
  networkAndLocationDisabled: 'OS-PLUG-GLOC-0017',
} as const;

const NATIVE_CODE_TO_KEY: Record<string, LocaleKey> = {
  [NATIVE_CODE.positionUnavailable]: 'error.position-unavailable',
  [NATIVE_CODE.permissionDenied]: 'error.permission-denied',
  [NATIVE_CODE.locationDisabled]: 'error.location-services-disabled',
  [NATIVE_CODE.enableLocationDenied]: 'error.location-services-disabled',
  [NATIVE_CODE.locationSettingsError]: 'error.location-services-disabled',
  [NATIVE_CODE.networkAndLocationDisabled]: 'error.location-services-disabled',
  [NATIVE_CODE.timeout]: 'error.timeout',
  [NATIVE_CODE.googleServicesResolvable]:
    'error.google-play-services-unavailable',
  [NATIVE_CODE.googleServicesError]: 'error.google-play-services-unavailable',
};

export type GeolocationErrorDescription = {
  key: LocaleKey;
  /** Raw native message, surfaced only when the code is not recognised. */
  detail?: string;
};

const isNativeError = (
  error: unknown
): error is { code?: unknown; message?: unknown } =>
  typeof error === 'object' && error !== null;

/**
 * Maps an error thrown by the Capacitor Geolocation plugin (or anything else
 * thrown while fetching the position natively) to a translation key. Unknown
 * errors keep the raw message as `detail` so the cause is visible to the user
 * and to support, rather than being flattened to "unknown error".
 */
export const describeNativeGeolocationError = (
  error: unknown
): GeolocationErrorDescription => {
  if (isNativeError(error)) {
    const code = typeof error.code === 'string' ? error.code : undefined;
    const key = code ? NATIVE_CODE_TO_KEY[code] : undefined;
    if (key) return { key };

    const message =
      typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : undefined;
    const detail = [code, message].filter(Boolean).join(': ');
    if (detail)
      return { key: 'error.unknown-geolocation-error-detail', detail };
  } else if (typeof error === 'string' && error.trim()) {
    return { key: 'error.unknown-geolocation-error-detail', detail: error };
  }

  return { key: 'error.unknown-geolocation-error' };
};

/** Maps a browser `GeolocationPositionError` code to a translation key. */
export const describeWebGeolocationError = (
  error: GeolocationPositionError
): GeolocationErrorDescription => {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return { key: 'error.permission-denied' };
    case error.POSITION_UNAVAILABLE:
      return { key: 'error.position-unavailable' };
    case error.TIMEOUT:
      return { key: 'error.timeout' };
    default:
      return { key: 'error.unknown-geolocation-error' };
  }
};
