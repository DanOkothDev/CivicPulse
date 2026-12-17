import { useEffect, useState } from 'react';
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

type MyCapturesScreenProps = { onBack: () => void };

export default function MyCapturesScreen({ onBack }: MyCapturesScreenProps) {
  const [captures, setCaptures] = useState<StoredCapture[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<StoredCapture | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [unavailableImages, setUnavailableImages] = useState<Set<string>>(() => new Set());
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 600);
  const columns = contentWidth >= 500 ? 4 : 3;
  const gap = 8;
  const tileSize = (contentWidth - 32 - gap * (columns - 1)) / columns;

  async function loadCaptures() {
    setLoading(true);
    setLoadError('');
    try {
      setCaptures(await getStoredCaptures());
      setUnavailableImages(new Set());
    } catch {
      setLoadError('Your saved captures could not be loaded. Check your device storage and try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadCaptures(); }, []);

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
          <Pressable onPress={selectedCapture ? () => setSelectedCapture(null) : onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={selectedCapture ? 'Back to captures' : 'Back to camera'}>
            <Ionicons name="arrow-back" size={23} color={colors.primaryDark} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{selectedCapture ? 'Capture details' : 'My Captures'}</Text>
            {!selectedCapture && <Text style={styles.subtitle}>{captures.length} {captures.length === 1 ? 'capture' : 'captures'} saved on this device</Text>}
          </View>
        </View>

        {selectedCapture ? (
          <ScrollView contentContainerStyle={styles.detailContent}>
            {renderPhoto(selectedCapture, contentWidth - 32, true)}
            <Text style={styles.detailDate}>{new Date(selectedCapture.capturedAt).toLocaleString()}</Text>
            <View style={styles.detailsCard}>
              <DetailRow label="Location status" value={selectedCapture.locationStatus === 'available' ? 'Available' : 'Unavailable'} />
              {selectedCapture.latitude !== null && selectedCapture.longitude !== null && (
                <DetailRow label="Coordinates" value={`${selectedCapture.latitude.toFixed(6)}, ${selectedCapture.longitude.toFixed(6)}`} />
              )}
              {selectedCapture.accuracy !== null && <DetailRow label="Location accuracy" value={`±${Math.round(selectedCapture.accuracy)} m`} />}
              <DetailRow label="Sync status" value={selectedCapture.syncStatus === 'pending' ? 'Pending' : 'Saved locally'} last />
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
            <Pressable onPress={() => void loadCaptures()} style={styles.retryButton} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : captures.length === 0 ? (
          <View style={styles.stateContainer}>
            <Ionicons name="images-outline" size={54} color={colors.primary} />
            <Text style={styles.emptyTitle}>No captures yet</Text>
            <Text style={styles.stateText}>Photos you confirm will be saved here on your device.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.grid}>
            {captures.map((capture) => (
              <Pressable key={capture.captureId} onPress={() => setSelectedCapture(capture)} accessibilityRole="button" accessibilityLabel={`View capture from ${new Date(capture.capturedAt).toLocaleString()}`}>
                {renderPhoto(capture, tileSize)}
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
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
  detailContent: { padding: 16, paddingBottom: 28 },
  detailImage: { height: 360, backgroundColor: '#07131D', alignSelf: 'center' },
  detailDate: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 18, marginBottom: 12 },
  detailsCard: { paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  detailRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  lastDetailRow: { borderBottomWidth: 0 },
  detailLabel: { color: colors.muted, fontSize: 13 },
  detailValue: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' },
});
