import React, { ReactElement, useEffect, useState } from 'react';
import {
  Alert,
  ButtonWithIcon,
  Box,
  InputWithLabelRow,
  ReadOnlyInput,
  Stack,
  Typography,
  useTranslation,
  LocationIcon,
} from '@openmsupply-client/common';
import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import {
  describeNativeGeolocationError,
  describeWebGeolocationError,
  GeolocationErrorDescription,
} from './geolocationError';

// A cold high-accuracy GPS fix on a tablet regularly takes longer than the
// plugin's 10 second default, and the plugin reports that as a timeout error.
const POSITION_TIMEOUT_MS = 30_000;

interface DisplayCoordinatesProps {
  latitude: number;
  longitude: number;
  onDraftPropertiesChange: (latitude: number, longitude: number) => void;
}

export const DisplayCoordinates = ({
  latitude,
  longitude,
  onDraftPropertiesChange,
}: DisplayCoordinatesProps): ReactElement => {
  const t = useTranslation();

  const [loading, setLoading] = useState(false);
  const [distance, setDistance] = useState<number>();
  const [errorMessage, setErrorMessage] = useState<string>();

  // Follows haversine formula to calculate the distance
  const calculateDistance = (targetLat: number, targetLng: number) => {
    const R = 6371; // Earth radius in kilometers
    const toRadians = (degrees: number) => degrees * (Math.PI / 180);

    const lat1 = toRadians(latitude);
    const lat2 = toRadians(targetLat);
    const deltaLat = toRadians(targetLat - latitude);
    const deltaLng = toRadians(targetLng - longitude);

    const a =
      Math.sin(deltaLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const distance = R * c; // in Kilometers
    setDistance(parseFloat(distance.toFixed(6)));
  };

  const updateCoordinates = (latitude: number, longitude: number): void => {
    const fixedLatitude = parseFloat(latitude.toFixed(6));
    const fixedLongitude = parseFloat(longitude.toFixed(6));
    onDraftPropertiesChange(fixedLatitude, fixedLongitude);
  };

  const showError = ({ key, detail }: GeolocationErrorDescription) =>
    setErrorMessage(t(key, { detail }));

  const fetchCoordinates = async (
    onSuccess: (latitude: number, longitude: number) => void
  ) => {
    setLoading(true);
    setErrorMessage(undefined);
    try {
      const isNativePlatform = Capacitor.isNativePlatform();
      const isGeolocationPluginAvailable =
        Capacitor.isPluginAvailable('Geolocation');

      // Sets coordinates for Android devices
      if (isGeolocationPluginAvailable && isNativePlatform) {
        try {
          // With `enableHighAccuracy`, the plugin requires the precise
          // ("location") permission on Android 12+, not just coarse.
          let permission = await Geolocation.checkPermissions();
          if (permission.location !== 'granted') {
            permission = await Geolocation.requestPermissions();
          }
          if (permission.location !== 'granted') {
            showError({ key: 'error.permission-denied' });
            return;
          }

          const position = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: POSITION_TIMEOUT_MS,
          });
          onSuccess(position.coords.latitude, position.coords.longitude);
        } catch (error) {
          // The plugin rejects with `{ code, message }` (e.g. location
          // services off, Google Play Services missing, timeout). Report the
          // actual reason rather than a generic failure.
          console.error('Geolocation error', error);
          showError(describeNativeGeolocationError(error));
        }
        return;
      }

      // Sets coordinates for browsers
      if ('geolocation' in navigator && !isNativePlatform) {
        navigator.geolocation.getCurrentPosition(
          (position: GeolocationPosition) =>
            onSuccess(position.coords.latitude, position.coords.longitude),
          (error: GeolocationPositionError) =>
            showError(describeWebGeolocationError(error)),
          { enableHighAccuracy: true, timeout: POSITION_TIMEOUT_MS }
        );
        return;
      }

      showError({ key: 'error.geolocation-not-supported' });
      return;
    } catch (error) {
      console.error('Geolocation error', error);
      showError(describeNativeGeolocationError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // If latitude and longitude are provided, calculate the user's distance from them
    if (latitude !== 0 && longitude !== 0) fetchCoordinates(calculateDistance);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude]);

  const formatCoordinate = (
    coordinate: number,
    isLatitude?: boolean
  ): string => {
    const direction = isLatitude
      ? coordinate >= 0
        ? 'N'
        : 'S'
      : coordinate >= 0
        ? 'E'
        : 'W';

    const absolute = Math.abs(coordinate);
    const degrees = Math.floor(absolute);
    const minutes = Math.floor((absolute - degrees) * 60);
    const seconds = ((absolute * 3600) % 60).toFixed(3);
    return `${direction} ${degrees}° ${minutes}' ${seconds}"`;
  };

  const isLatitude = true;
  const formattedLatitude = formatCoordinate(latitude ?? 0, isLatitude);
  const formattedLongitude = formatCoordinate(longitude ?? 0, !isLatitude);

  return (
    <>
      <Typography fontWeight="bold">{t('label.gps-coordinates')}:</Typography>
      {loading ? (
        <Box sx={{ pb: 2, display: 'flex', justifyContent: 'center' }}>
          <Typography>{t('label.fetching-coordinates')}</Typography>
        </Box>
      ) : errorMessage && latitude === 0 && longitude === 0 ? (
        <Box sx={{ pb: 2, display: 'flex', justifyContent: 'center' }}>
          <Alert severity="error">{errorMessage}</Alert>
        </Box>
      ) : (
        <Stack direction="row">
          <Box sx={{ flexGrow: 1 }}>
            <InputWithLabelRow
              label={t('label.latitude')}
              Input={
                <ReadOnlyInput value={`${latitude} / ${formattedLatitude}`} />
              }
            />
            <InputWithLabelRow
              label={t('label.longitude')}
              Input={
                <ReadOnlyInput value={`${longitude} / ${formattedLongitude}`} />
              }
            />
          </Box>
          <ButtonWithIcon
            onClick={() => {
              fetchCoordinates(updateCoordinates);
            }}
            Icon={<LocationIcon />}
            label={t('label.update-live-location')}
          />
        </Stack>
      )}
      <InputWithLabelRow
        label={t('label.distance')}
        labelProps={{
          sx: {
            width: 180,
          },
        }}
        Input={<ReadOnlyInput value={`${distance ?? 0}`} />}
      />
    </>
  );
};
