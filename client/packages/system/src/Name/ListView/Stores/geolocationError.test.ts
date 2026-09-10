import {
  describeNativeGeolocationError,
  describeWebGeolocationError,
} from './geolocationError';

describe('describeNativeGeolocationError', () => {
  it('maps location services being off to a specific message', () => {
    expect(
      describeNativeGeolocationError({
        code: 'OS-PLUG-GLOC-0007',
        message: 'Location services are not enabled.',
      })
    ).toEqual({ key: 'error.location-services-disabled' });
  });

  it.each([
    ['OS-PLUG-GLOC-0009', 'error.location-services-disabled'],
    ['OS-PLUG-GLOC-0016', 'error.location-services-disabled'],
    ['OS-PLUG-GLOC-0017', 'error.location-services-disabled'],
    ['OS-PLUG-GLOC-0003', 'error.permission-denied'],
    ['OS-PLUG-GLOC-0010', 'error.timeout'],
    ['OS-PLUG-GLOC-0002', 'error.position-unavailable'],
    ['OS-PLUG-GLOC-0014', 'error.google-play-services-unavailable'],
    ['OS-PLUG-GLOC-0015', 'error.google-play-services-unavailable'],
  ])('maps %s to %s', (code, key) => {
    expect(describeNativeGeolocationError({ code, message: 'x' })).toEqual({
      key,
    });
  });

  it('keeps the native code and message for an unrecognised error', () => {
    expect(
      describeNativeGeolocationError({
        code: 'OS-PLUG-GLOC-0099',
        message: 'Something new.',
      })
    ).toEqual({
      key: 'error.unknown-geolocation-error-detail',
      detail: 'OS-PLUG-GLOC-0099: Something new.',
    });
  });

  it('keeps the message of a plain Error', () => {
    expect(describeNativeGeolocationError(new Error('bridge gone'))).toEqual({
      key: 'error.unknown-geolocation-error-detail',
      detail: 'bridge gone',
    });
  });

  it('keeps a string rejection', () => {
    expect(
      describeNativeGeolocationError(
        'Geolocation does not have an implementation of "getCurrentPosition".'
      )
    ).toEqual({
      key: 'error.unknown-geolocation-error-detail',
      detail:
        'Geolocation does not have an implementation of "getCurrentPosition".',
    });
  });

  it('falls back to the generic message when there is nothing to report', () => {
    expect(describeNativeGeolocationError(undefined)).toEqual({
      key: 'error.unknown-geolocation-error',
    });
    expect(describeNativeGeolocationError({})).toEqual({
      key: 'error.unknown-geolocation-error',
    });
  });
});

describe('describeWebGeolocationError', () => {
  const positionError = (code: number): GeolocationPositionError => ({
    code,
    message: '',
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  });

  it.each([
    [1, 'error.permission-denied'],
    [2, 'error.position-unavailable'],
    [3, 'error.timeout'],
    [99, 'error.unknown-geolocation-error'],
  ])('maps code %s to %s', (code, key) => {
    expect(describeWebGeolocationError(positionError(code))).toEqual({ key });
  });
});
