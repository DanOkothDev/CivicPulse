import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  type AppStateStatus,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import { colors } from '../../theme/colors';
import type { CaptureMetadata } from './types';

type LocationSnapshot = Pick<CaptureMetadata, 'latitude' | 'longitude' | 'accuracy' | 'locationStatus'>;

type CameraScreenProps = {
  onClose: () => void;
  onOpenGallery: () => void;
  onConfirm: (capture: CaptureMetadata) => Promise<void>;
  saving: boolean;
  saveError: string;
  visible: boolean;
};

export default function CameraScreen({ onClose, onOpenGallery, onConfirm, saving, saveError, visible }: CameraScreenProps) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [refreshedPermission, setRefreshedPermission] = useState<typeof permission>(null);
  const [permissionRequested, setPermissionRequested] = useState(false);
  const [capture, setCapture] = useState<CaptureMetadata | null>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permissionActionError, setPermissionActionError] = useState('');
  const [permissionBusy, setPermissionBusy] = useState(false);
  const [locationStatus, setLocationStatus] = useState<'getting' | 'available' | 'unavailable'>('getting');
  const [showAvailableLocation, setShowAvailableLocation] = useState(true);
  const [locationCanAskAgain, setLocationCanAskAgain] = useState<boolean | null>(null);
  const [locationError, setLocationError] = useState('');
  const locationStatusRef = useRef<'getting' | 'available' | 'unavailable'>('getting');
  const locationSnapshotRef = useRef<LocationSnapshot>({
    latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable',
  });
  const cameraRef = useRef<CameraView>(null);
  const confirmationInProgress = useRef(false);
  const currentPermission = refreshedPermission ?? permission;

  useEffect(() => {
    if (locationStatus === 'available') {
      setShowAvailableLocation(true);
      const timeout = setTimeout(() => setShowAvailableLocation(false), 3000);
      return () => clearTimeout(timeout);
    }
    setShowAvailableLocation(true);
  }, [locationStatus]);

  function updateLocationStatus(status: 'getting' | 'available' | 'unavailable') {
    locationStatusRef.current = status;
    setLocationStatus(status);
  }

  function updateLocationSnapshot(snapshot: LocationSnapshot) {
    locationSnapshotRef.current = snapshot;
  }

  useEffect(() => {
    let active = true;
    setPermissionRequested(true);
    requestPermission().then((result) => {
      if (active) setRefreshedPermission(result);
      if (active && !result.granted) {
        setError('Camera access is needed to take a photo. Allow camera access in your device settings, then try again.');
      }
    }).catch(() => {
      if (active) setError('We could not request camera access. Check your device settings and try again.');
    });
    return () => { active = false; };
  }, [requestPermission]);

  useEffect(() => {
    let active = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        getPermission().then((result) => {
          if (active) {
            setRefreshedPermission(result);
            setPermissionActionError('');
          }
        }).catch(() => {
          if (active) setPermissionActionError('Could not refresh camera access. Please try again.');
        });
      }
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [getPermission]);

  async function acquireCurrentLocation() {
    updateLocationStatus('getting');
    setLocationError('');
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const snapshot: LocationSnapshot = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        locationStatus: 'available',
      };
      updateLocationSnapshot(snapshot);
      updateLocationStatus('available');
    } catch {
      updateLocationSnapshot({ latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable' });
      updateLocationStatus('unavailable');
      setLocationError('Location is unavailable. You can still take a photo.');
    }
  }

  async function acquireLocationOnEntry() {
    try {
      let result = await Location.getForegroundPermissionsAsync();
      setLocationCanAskAgain(result.canAskAgain);
      if (!result.granted && result.status === 'undetermined') {
        result = await Location.requestForegroundPermissionsAsync();
        setLocationCanAskAgain(result.canAskAgain);
      }
      if (result.granted) {
        await acquireCurrentLocation();
      } else {
        updateLocationSnapshot({ latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable' });
        updateLocationStatus('unavailable');
      }
    } catch {
      updateLocationSnapshot({ latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable' });
      updateLocationStatus('unavailable');
      setLocationError('Location is unavailable. You can still take a photo.');
    }
  }

  async function retryLocationPermission() {
    setLocationError('');
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      setLocationCanAskAgain(result.canAskAgain);
      if (result.granted) {
        await acquireCurrentLocation();
      } else {
        updateLocationSnapshot({ latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable' });
        updateLocationStatus('unavailable');
      }
    } catch {
      setLocationError('Could not request location permission. You can still take a photo.');
    }
  }

  useEffect(() => {
    void acquireLocationOnEntry();
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void Location.getForegroundPermissionsAsync().then((result) => {
          setLocationCanAskAgain(result.canAskAgain);
          if (result.granted && locationStatusRef.current === 'unavailable') void acquireCurrentLocation();
          if (!result.granted) {
            updateLocationStatus('unavailable');
            updateLocationSnapshot({ latitude: null, longitude: null, accuracy: null, locationStatus: 'unavailable' });
          }
        }).catch(() => setLocationError('Could not refresh location permission. You can still take a photo.'));
      }
    });
    return () => subscription.remove();
  }, []);

  async function openLocationSettings() {
    setLocationError('');
    try {
      await Linking.openSettings();
    } catch {
      setLocationError('Could not open device settings. Please open Settings manually.');
    }
  }

  async function retryPermission() {
    setPermissionBusy(true);
    setPermissionActionError('');
    try {
      const result = await requestPermission();
      setRefreshedPermission(result);
      if (!result.granted) setPermissionActionError('Camera access is still unavailable. You can try again or open device settings.');
    } catch {
      setPermissionActionError('Could not request camera access. Please try again.');
    } finally {
      setPermissionBusy(false);
    }
  }

  async function openSettings() {
    setPermissionActionError('');
    try {
      await Linking.openSettings();
    } catch {
      setPermissionActionError('Could not open device settings. Open Settings manually to allow camera access.');
    }
  }

  async function takePhoto() {
    if (!cameraRef.current || busy) return;
    setBusy(true);
    setError('');
    try {
      const capturedAt = new Date().toISOString();
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85 });
      if (photo?.uri) {
        setCapture({
          captureId: Crypto.randomUUID(),
          capturedAt,
          ...locationSnapshotRef.current,
          photoUri: photo.uri,
        });
      }
      else setError('The camera did not return a photo. Please try again.');
    } catch {
      setError('We could not take that photo. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmPhoto() {
    if (!capture || saving || confirmationInProgress.current) return;
    confirmationInProgress.current = true;
    try {
      await onConfirm(capture);
    } catch {
      // The parent supplies the persistence error; retain capture for retry.
    } finally {
      confirmationInProgress.current = false;
    }
  }

  if (!permissionRequested || !currentPermission) {
    return <FeedbackScreen onClose={onClose} hidden={!visible} title="Preparing camera" message="Please wait while we check camera access." loading />;
  }

  if (!currentPermission.granted) {
    return (
      <FeedbackScreen
        onClose={onClose}
        hidden={!visible}
        title="Camera access needed"
        message={currentPermission.canAskAgain
          ? 'Camera access lets CivicPulse Camera take a photograph. Allow access to continue.'
          : 'Camera access has been turned off for this app. Open device settings and allow camera access to continue.'}
        actionError={permissionActionError}
        action={currentPermission.canAskAgain
          ? { label: permissionBusy ? 'Trying…' : 'Try Again', onPress: retryPermission, disabled: permissionBusy }
          : { label: 'Open Settings', onPress: openSettings }}
        loading={permissionBusy}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, !visible && styles.hidden]}>
      {capture ? (
        <View style={styles.previewContainer}>
          <Image source={{ uri: capture.photoUri }} style={styles.previewImage} resizeMode="contain" />
          <View style={styles.previewHeader}>
            <Pressable onPress={onClose} disabled={saving} accessibilityRole="button" accessibilityLabel="Close camera" style={styles.headerButton}>
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.previewTitle}>Review photo</Text>
            <Pressable onPress={onOpenGallery} accessibilityRole="button" accessibilityLabel="Open My Captures" style={styles.headerButton}>
              <Ionicons name="images-outline" size={21} color="#FFFFFF" />
            </Pressable>
          </View>
          <View style={styles.previewActions}>
            <Pressable onPress={() => { setCapture(null); setError(''); }} disabled={saving} style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryButtonText}>Retake</Text>
            </Pressable>
            <Pressable onPress={confirmPhoto} disabled={saving} style={[styles.primaryButton, saving && styles.disabled]} accessibilityRole="button">
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Confirm photo</Text>}
            </Pressable>
          </View>
          {!!saveError && <Text accessibilityRole="alert" style={styles.saveError}>{saveError}</Text>}
          <Text style={styles.temporaryNote}>Confirm to save this photo on your device. If saving fails, you can retry.</Text>
        </View>
      ) : (
        <View style={styles.cameraContainer}>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} />
          <View style={styles.cameraHeader}>
            <Text style={styles.cameraTitle}>Capture issue</Text>
          </View>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <View style={styles.locationStatus}>
            {(locationStatus === 'unavailable' || (locationStatus === 'available' && showAvailableLocation) || locationStatus === 'getting') && (
              <Text style={styles.locationStatusText}>{locationStatus === 'getting' ? 'Getting location' : locationStatus === 'available' ? 'Location available' : 'Location unavailable'}</Text>
            )}
            {locationStatus === 'unavailable' && locationCanAskAgain === false && (
              <Pressable onPress={openLocationSettings} accessibilityRole="button"><Text style={styles.locationSettings}>Open Settings</Text></Pressable>
            )}
            {locationStatus === 'unavailable' && locationCanAskAgain === true && (
              <Pressable onPress={retryLocationPermission} accessibilityRole="button"><Text style={styles.locationSettings}>Try Again</Text></Pressable>
            )}
            {!!locationError && <Text accessibilityRole="alert" style={styles.locationError}>{locationError}</Text>}
          </View>
          <View style={styles.cameraFooter}>
            <View style={styles.cameraControls}>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close camera" style={styles.headerButton}>
                <Ionicons name="close" size={25} color="#FFFFFF" />
              </Pressable>
              <Pressable
                onPress={takePhoto}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Take photo"
                style={({ pressed }) => [styles.shutterOuter, styles.centerShutter, pressed && styles.shutterPressed, busy && styles.disabled]}
              >
                {busy ? <ActivityIndicator color={colors.primary} /> : <View style={styles.shutterInner} />}
              </Pressable>
              <View style={styles.headerActions}>
                <Pressable onPress={onOpenGallery} accessibilityRole="button" accessibilityLabel="Open My Captures" style={styles.headerButton}>
                  <Ionicons name="images-outline" size={21} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={() => setFacing((current) => current === 'back' ? 'front' : 'back')} accessibilityRole="button" accessibilityLabel="Flip camera" style={styles.headerButton}>
                  <Ionicons name="camera-reverse-outline" size={23} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function FeedbackScreen({ onClose, hidden = false, title, message, loading = false, actionError = '', action }: {
  onClose: () => void;
  hidden?: boolean;
  title: string;
  message: string;
  loading?: boolean;
  actionError?: string;
  action?: { label: string; onPress: () => void; disabled?: boolean };
}) {
  return (
    <SafeAreaView style={[styles.feedbackScreen, hidden && styles.hidden]}>
      <Pressable onPress={onClose} accessibilityRole="button" style={styles.closeTextButton}><Text style={styles.closeText}>‹  Back</Text></Pressable>
      <View style={styles.feedbackContent}>
        {loading && <ActivityIndicator color={colors.primary} size="large" />}
        <Text style={styles.feedbackTitle}>{title}</Text>
        <Text style={styles.feedbackMessage}>{message}</Text>
      </View>
      {!!actionError && <Text accessibilityRole="alert" style={styles.settingsError}>{actionError}</Text>}
      {action && (
        <Pressable
          onPress={action.onPress}
          disabled={action.disabled}
          accessibilityRole="button"
          style={({ pressed }) => [styles.permissionAction, pressed && styles.permissionActionPressed, action.disabled && styles.disabled]}
        >
          <Text style={styles.permissionActionText}>{action.label}</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#07131D' },
  hidden: { display: 'none' },
  cameraContainer: { flex: 1, justifyContent: 'space-between', backgroundColor: '#07131D' },
  cameraHeader: { paddingTop: 12, alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cameraTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  headerButton: { minWidth: 58, minHeight: 42, borderRadius: 22, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: '#102638CC' },
  headerButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  error: { marginHorizontal: 20, padding: 12, borderRadius: 10, backgroundColor: '#8A2534', color: '#FFFFFF', textAlign: 'center', overflow: 'hidden' },
  cameraFooter: { alignItems: 'center', paddingHorizontal: 18, paddingBottom: 24, gap: 13 },
  cameraControls: { width: '100%', minHeight: 78, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', position: 'relative' },
  centerShutter: { position: 'absolute', left: '50%', marginLeft: -38 },
  offlineLabel: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', backgroundColor: '#102638CC', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
  shutterOuter: { width: 76, height: 76, borderRadius: 38, borderWidth: 5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  shutterPressed: { opacity: 0.72, transform: [{ scale: 0.96 }] },
  disabled: { opacity: 0.65 },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFFFFF' },
  previewContainer: { flex: 1, backgroundColor: '#07131D', justifyContent: 'center' },
  previewImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  previewHeader: { position: 'absolute', top: 12, left: 18, right: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  headerSpacer: { width: 58 },
  previewActions: { position: 'absolute', bottom: 36, left: 22, right: 22, flexDirection: 'row', gap: 12 },
  secondaryButton: { flex: 1, minHeight: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.border },
  secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  primaryButton: { flex: 1, minHeight: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  saveError: { position: 'absolute', bottom: 155, left: 28, right: 28, color: '#FFFFFF', backgroundColor: '#8A2534', padding: 11, borderRadius: 10, textAlign: 'center', fontSize: 13 },
  temporaryNote: { position: 'absolute', bottom: 98, left: 28, right: 28, textAlign: 'center', color: '#FFFFFF', fontSize: 12 },
  feedbackScreen: { flex: 1, backgroundColor: colors.background, padding: 22 },
  closeTextButton: { alignSelf: 'flex-start', paddingVertical: 8, paddingRight: 14 },
  closeText: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  feedbackContent: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, gap: 12 },
  feedbackTitle: { color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  feedbackMessage: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  permissionAction: { position: 'absolute', bottom: 28, left: 22, right: 22, minHeight: 54, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  permissionActionPressed: { backgroundColor: colors.primaryDark },
  permissionActionText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  settingsError: { position: 'absolute', bottom: 92, left: 22, right: 22, color: '#8A2534', backgroundColor: '#FCEAEC', padding: 11, borderRadius: 10, textAlign: 'center', fontSize: 13 },
  locationStatus: { position: 'absolute', top: 66, alignSelf: 'center', alignItems: 'center', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 16, backgroundColor: '#102638CC' },
  locationStatusText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  locationSettings: { color: '#BFE5FF', fontSize: 12, fontWeight: '800' },
  locationError: { maxWidth: 280, color: '#FFFFFF', fontSize: 11, textAlign: 'center' },
});
