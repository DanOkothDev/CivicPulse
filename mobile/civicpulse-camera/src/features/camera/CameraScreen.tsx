import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { colors } from '../../theme/colors';

type CameraScreenProps = {
  onClose: () => void;
  onConfirm: () => void;
};

export default function CameraScreen({ onClose, onConfirm }: CameraScreenProps) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [refreshedPermission, setRefreshedPermission] = useState<typeof permission>(null);
  const [permissionRequested, setPermissionRequested] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permissionActionError, setPermissionActionError] = useState('');
  const [permissionBusy, setPermissionBusy] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const currentPermission = refreshedPermission ?? permission;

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
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85 });
      if (photo?.uri) setPhotoUri(photo.uri);
      else setError('The camera did not return a photo. Please try again.');
    } catch {
      setError('We could not take that photo. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!permissionRequested || !currentPermission) {
    return <FeedbackScreen onClose={onClose} title="Preparing camera" message="Please wait while we check camera access." loading />;
  }

  if (!currentPermission.granted) {
    return (
      <FeedbackScreen
        onClose={onClose}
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
    <SafeAreaView style={styles.safeArea}>
      {photoUri ? (
        <View style={styles.previewContainer}>
          <Image source={{ uri: photoUri }} style={styles.previewImage} resizeMode="contain" />
          <View style={styles.previewHeader}>
            <Pressable onPress={onClose} accessibilityRole="button" style={styles.headerButton}><Text style={styles.headerButtonText}>Close</Text></Pressable>
            <Text style={styles.previewTitle}>Review photo</Text>
            <View style={styles.headerSpacer} />
          </View>
          <View style={styles.previewActions}>
            <Pressable onPress={() => { setPhotoUri(null); setError(''); }} style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryButtonText}>Retake</Text>
            </Pressable>
            <Pressable onPress={onConfirm} style={styles.primaryButton} accessibilityRole="button">
              <Text style={styles.primaryButtonText}>Confirm photo</Text>
            </Pressable>
          </View>
          <Text style={styles.temporaryNote}>This photo is temporary and won’t be saved after leaving this screen.</Text>
        </View>
      ) : (
        <View style={styles.cameraContainer}>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} />
          <View style={styles.cameraHeader}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close camera" style={styles.headerButton}>
              <Text style={styles.headerButtonText}>Close</Text>
            </Pressable>
            <Text style={styles.cameraTitle}>Capture issue</Text>
            <Pressable onPress={() => setFacing((current) => current === 'back' ? 'front' : 'back')} accessibilityRole="button" accessibilityLabel="Flip camera" style={styles.headerButton}>
              <Text style={styles.headerButtonText}>Flip</Text>
            </Pressable>
          </View>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <View style={styles.cameraFooter}>
            <Text style={styles.offlineLabel}>Camera works offline</Text>
            <Pressable
              onPress={takePhoto}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              style={({ pressed }) => [styles.shutterOuter, pressed && styles.shutterPressed, busy && styles.disabled]}
            >
              {busy ? <ActivityIndicator color={colors.primary} /> : <View style={styles.shutterInner} />}
            </Pressable>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function FeedbackScreen({ onClose, title, message, loading = false, actionError = '', action }: {
  onClose: () => void;
  title: string;
  message: string;
  loading?: boolean;
  actionError?: string;
  action?: { label: string; onPress: () => void; disabled?: boolean };
}) {
  return (
    <SafeAreaView style={styles.feedbackScreen}>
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
  cameraContainer: { flex: 1, justifyContent: 'space-between', backgroundColor: '#07131D' },
  cameraHeader: { paddingHorizontal: 18, paddingTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cameraTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  headerButton: { minWidth: 58, minHeight: 42, borderRadius: 22, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: '#102638CC' },
  headerButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  error: { marginHorizontal: 20, padding: 12, borderRadius: 10, backgroundColor: '#8A2534', color: '#FFFFFF', textAlign: 'center', overflow: 'hidden' },
  cameraFooter: { alignItems: 'center', paddingBottom: 28, gap: 15 },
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
});
