import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { getStoredCaptures, type StoredCapture } from './captureStorage';
import { isCaptureVisibleToAccount } from './captureOwnership';

type MyCapturesScreenProps = {
  onBack: () => void;
  accountUserId: number | null;
  syncRevision: number;
  onRetryCapture: (captureId: string) => Promise<void>;
};

export default function MyCapturesScreen({
  onBack,
  accountUserId,
  syncRevision,
  onRetryCapture,
}: MyCapturesScreenProps) {
  const [captures, setCaptures] = useState<StoredCapture[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<StoredCapture | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryError, setRetryError] = useState('');
  const [retryingCaptureId, setRetryingCaptureId] = useState<string | null>(null);
  const [unavailableImages, setUnavailableImages] = useState<Set<string>>(() => new Set());
  const lastAccountUserId = useRef(accountUserId);
  const accountGeneration = useRef(0);
  const captureLoadSequence = useRef(0);
  const retrySequence = useRef(0);
  const mounted = useRef(true);
  const screenContext = useRef({
    accountUserId,
    captureId: null as string | null,
    generation: 0,
  });
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 600);
  const columns = contentWidth >= 500 ? 4 : 3;
  const gap = 8;
  const tileSize = (contentWidth - 32 - gap * (columns - 1)) / columns;
  const visibleCaptures = captures.filter((capture) => (
    isCaptureVisibleToAccount(capture.accountUserId, accountUserId)
  ));
  const visibleSelectedCapture = selectedCapture
    && isCaptureVisibleToAccount(selectedCapture.accountUserId, accountUserId)
    ? selectedCapture
    : null;
  const selectedCaptureId = visibleSelectedCapture?.captureId ?? null;

  useLayoutEffect(() => {
    const previousContext = screenContext.current;
    const accountChanged = lastAccountUserId.current !== accountUserId;
    const captureChanged = previousContext.captureId !== selectedCaptureId;
    if (accountChanged || captureChanged) {
      screenContext.current = {
        accountUserId,
        captureId: selectedCaptureId,
        generation: previousContext.generation + 1,
      };
      retrySequence.current += 1;
      setRetryingCaptureId(null);
      setRetryError('');
    }

    if (accountChanged) {
      lastAccountUserId.current = accountUserId;
      accountGeneration.current += 1;
      captureLoadSequence.current += 1;
      setSelectedCapture(null);
      setCaptures([]);
    }
  }, [accountUserId, selectedCaptureId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      captureLoadSequence.current += 1;
      retrySequence.current += 1;
    };
  }, []);

  function getCurrentCaptureGeneration(captureId: string): number | null {
    const context = screenContext.current;
    return mounted.current
      && context.accountUserId === accountUserId
      && context.captureId === captureId
      ? context.generation
      : null;
  }

  function isCurrentUiRequest(
    requestAccountUserId: number | null,
    captureId: string,
    generation: number,
  ): boolean {
    const context = screenContext.current;
    return mounted.current
      && context.accountUserId === requestAccountUserId
      && context.captureId === captureId
      && context.generation === generation;
  }

  async function loadCaptures(
    forAccountUserId: number | null,
    isStillRelevant: () => boolean = () => true,
  ) {
    const requestId = ++captureLoadSequence.current;
    const requestAccountGeneration = accountGeneration.current;
    const isCurrentRequest = () => (
      mounted.current
      && requestId === captureLoadSequence.current
      && requestAccountGeneration === accountGeneration.current
      && screenContext.current.accountUserId === forAccountUserId
      && isStillRelevant()
    );
    if (!isCurrentRequest()) return;

    setLoading(true);
    setLoadError('');
    try {
      const savedCaptures = await getStoredCaptures(forAccountUserId);
      if (isCurrentRequest()) {
        setCaptures(savedCaptures);
        setSelectedCapture((current) => current
          ? savedCaptures.find((capture) => capture.captureId === current.captureId) ?? null
          : null);
        setUnavailableImages(new Set());
      }
    } catch {
      if (isCurrentRequest()) {
        setCaptures([]);
        setLoadError('Your saved captures could not be loaded. Check your device storage and try again.');
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }

  useEffect(() => {
    void loadCaptures(accountUserId);
  }, [accountUserId, syncRevision]);

  async function retryCapture(captureId: string) {
    const generation = getCurrentCaptureGeneration(captureId);
    if (generation === null || accountUserId === null) return;
    const requestId = ++retrySequence.current;
    const isCurrentRequest = () => (
      requestId === retrySequence.current
      && isCurrentUiRequest(accountUserId, captureId, generation)
    );
    setRetryingCaptureId(captureId);
    setRetryError('');
    try {
      await onRetryCapture(captureId);
    } catch (error) {
      if (isCurrentRequest()) {
        setRetryError(error instanceof Error ? error.message : 'This capture could not be retried.');
      }
    } finally {
      if (isCurrentRequest()) setRetryingCaptureId(null);
    }
  }

  function closeCaptureDetails() {
    setSelectedCapture(null);
  }

  function selectCapture(capture: StoredCapture) {
    setSelectedCapture(capture);
  }

  function markImageUnavailable(captureId: string) {
    setUnavailableImages((current) => new Set(current).add(captureId));
  }

  function renderPhoto(capture: StoredCapture, size: number, detail = false) {
    if (unavailableImages.has(capture.captureId)) {
      return (
        <View style={[styles.imageUnavailable, { width: size, height: size }, detail && styles.detailUnavailable]}>
          <Ionicons name="image-outline" size={detail ? 44 : 28} color={colors.muted} />
          <Text style={styles.unavailableText}>Photo unavailable</Text>
        </View>
      );
    }
    return (
      <Image
        source={{ uri: capture.photoUri }}
        style={{ width: size, height: size, ...(detail ? styles.detailImage : {}) }}
        resizeMode={detail ? 'contain' : 'cover'}
        onError={() => markImageUnavailable(capture.captureId)}
        accessible
        accessibilityLabel={`Capture from ${new Date(capture.capturedAt).toLocaleString()}`}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.content, { width: contentWidth }]}>
        <View style={styles.header}>
        <Pressable onPress={visibleSelectedCapture ? closeCaptureDetails : onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={visibleSelectedCapture ? 'Back to captures' : 'Back to home'}>
            <Ionicons name="arrow-back" size={23} color={colors.primaryDark} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{visibleSelectedCapture ? 'Capture details' : 'My Captures'}</Text>
            {!visibleSelectedCapture && <Text style={styles.subtitle}>{visibleCaptures.length} {visibleCaptures.length === 1 ? 'capture' : 'captures'} saved on this device</Text>}
          </View>
        </View>

        {visibleSelectedCapture ? (
          <ScrollView contentContainerStyle={styles.detailContent}>
            {renderPhoto(visibleSelectedCapture, contentWidth - 32, true)}
            <Text style={styles.detailDate}>{new Date(visibleSelectedCapture.capturedAt).toLocaleString()}</Text>
            <View style={styles.detailsCard}>
              <DetailRow label="Location status" value={visibleSelectedCapture.locationStatus === 'available' ? 'Available' : 'Unavailable'} />
              {visibleSelectedCapture.latitude !== null && visibleSelectedCapture.longitude !== null && (
                <DetailRow label="Coordinates" value={`${visibleSelectedCapture.latitude.toFixed(6)}, ${visibleSelectedCapture.longitude.toFixed(6)}`} />
              )}
              {visibleSelectedCapture.accuracy !== null && <DetailRow label="Location accuracy" value={`±${Math.round(visibleSelectedCapture.accuracy)} m`} />}
              <DetailRow
                label="Account"
                value={visibleSelectedCapture.accountUserId === null
                  ? 'Unbound capture saved offline'
                  : 'Bound to your resident account'}
              />
              <DetailRow
                label="Sync status"
                value={syncStatusLabel(visibleSelectedCapture.syncStatus)}
                last={!visibleSelectedCapture.lastSyncError && visibleSelectedCapture.syncStatus !== 'failed'}
              />
              {visibleSelectedCapture.lastSyncError ? (
                <Text accessibilityLiveRegion="polite" style={styles.syncError}>
                  {visibleSelectedCapture.lastSyncError}
                </Text>
              ) : null}
              {retryError ? (
                <Text accessibilityLiveRegion="polite" style={styles.syncError}>
                  {retryError}
                </Text>
              ) : null}
              {visibleSelectedCapture.syncStatus === 'failed' && accountUserId !== null ? (
                <Pressable
                  onPress={() => void retryCapture(visibleSelectedCapture.captureId)}
                  disabled={retryingCaptureId === visibleSelectedCapture.captureId}
                  style={[styles.retryButton, { marginVertical: 12, opacity: retryingCaptureId === visibleSelectedCapture.captureId ? 0.6 : 1 }]}
                  accessibilityRole="button"
                >
                  {retryingCaptureId === visibleSelectedCapture.captureId
                    ? <ActivityIndicator color="#FFFFFF" />
                    : <Text style={styles.retryText}>Retry upload</Text>}
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        ) : loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Loading your captures…</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Ionicons name="alert-circle-outline" size={42} color="#A52B36" />
            <Text style={styles.stateText}>{loadError}</Text>
            <Pressable onPress={() => void loadCaptures(accountUserId)} style={styles.retryButton} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : visibleCaptures.length === 0 ? (
          <View style={styles.stateContainer}>
            <Ionicons name="images-outline" size={54} color={colors.primary} />
            <Text style={styles.emptyTitle}>No captures yet</Text>
            <Text style={styles.stateText}>Photos you confirm will be saved here on your device.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.grid}>
            {visibleCaptures.map((capture) => (
              <Pressable key={capture.captureId} onPress={() => selectCapture(capture)} accessibilityRole="button" accessibilityLabel={`View ${syncStatusLabel(capture.syncStatus)} capture from ${new Date(capture.capturedAt).toLocaleString()}`}>
                <View style={{ width: tileSize, height: tileSize }}>
                  {renderPhoto(capture, tileSize)}
                  {capture.syncStatus === 'failed' ? (
                    <View style={styles.failedBadge}>
                      <Text style={styles.failedBadgeText}>Retry needed</Text>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

function syncStatusLabel(status: StoredCapture['syncStatus']): string {
  switch (status) {
    case 'pending': return 'Waiting to upload';
    case 'uploading': return 'Uploading';
    case 'uploaded': return 'Uploaded to CivicPulse';
    case 'failed': return 'Needs attention';
  }
}

function DetailRow({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.detailRow, last && styles.lastDetailRow]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, alignSelf: 'center' },
  header: { minHeight: 72, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue },
  headerCopy: { marginLeft: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  grid: { padding: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  imageUnavailable: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue, padding: 5 },
  detailUnavailable: { alignSelf: 'center', width: '100%' },
  unavailableText: { color: colors.muted, fontSize: 10, textAlign: 'center', marginTop: 4 },
  stateContainer: { flex: 1, padding: 28, alignItems: 'center', justifyContent: 'center', gap: 13 },
  stateText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  retryButton: { paddingHorizontal: 20, paddingVertical: 11, borderRadius: 12, backgroundColor: colors.primary, marginTop: 3 },
  retryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  syncError: { paddingVertical: 10, color: '#A52B36', fontSize: 13, lineHeight: 19 },
  failedBadge: { position: 'absolute', top: 5, right: 5, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: '#A52B36' },
  failedBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  detailContent: { padding: 16, paddingBottom: 28 },
  detailImage: { height: 360, backgroundColor: '#07131D', alignSelf: 'center' },
  detailDate: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 18, marginBottom: 12 },
  detailsCard: { paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  detailRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  lastDetailRow: { borderBottomWidth: 0 },
  detailLabel: { color: colors.muted, fontSize: 13 },
  detailValue: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' },
});
