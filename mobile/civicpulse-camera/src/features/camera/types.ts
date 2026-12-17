export type CaptureMetadata = {
  captureId: string;
  capturedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  locationStatus: 'available' | 'unavailable';
  photoUri: string;
};
