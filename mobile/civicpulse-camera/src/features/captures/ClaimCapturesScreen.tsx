import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { claimUnboundCaptures, getStoredCaptures, type StoredCapture } from './captureStorage';
import { runClaimAfterConfirmation } from './captureOwnership';

type ClaimCapturesScreenProps = {
  accountUserId: number;
  accountEmail: string;
  onBack: () => void;
  onCapturesChanged: (unboundCount: number) => void;
};

const NAVY = '#06214A';
const BLUE = '#0859A8';
const CYAN = '#0CB8E0';
const MUTED = '#5B7189';

function requestClaimConfirmation(count: number, accountEmail: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed: boolean) => {
      if (settled) return;
      settled = true;
      resolve(confirmed);
    };

    Alert.alert(
      'Confirm capture ownership',
      `Claiming ${count === 1 ? 'this capture' : `these ${count} captures`} permanently associates ${count === 1 ? 'it' : 'them'} with ${accountEmail} on this device. The photos will not be uploaded, deleted, or replaced.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => finish(false) },
        { text: 'Claim captures', onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

export default function ClaimCapturesScreen({
  accountUserId,
  accountEmail,
  onBack,
  onCapturesChanged,
}: ClaimCapturesScreenProps) {
  const [captures, setCaptures] = useState<StoredCapture[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const claimingRef = useRef(false);
  const activeAccountUserId = useRef<number | null>(accountUserId);
  activeAccountUserId.current = accountUserId;

  async function loadUnboundCaptures(isActive: () => boolean = () => true) {
    setLoading(true);
    setError('');
    try {
      const unboundCaptures = await getStoredCaptures(null);
      if (!isActive()) return;
      setCaptures(unboundCaptures);
      setSelectedIds(new Set());
      onCapturesChanged(unboundCaptures.length);
    } catch {
      if (isActive()) {
        setCaptures([]);
        setError('Offline captures could not be loaded. Check device storage and try again.');
      }
    } finally {
      if (isActive()) setLoading(false);
    }
  }

  useEffect(() => {
    activeAccountUserId.current = accountUserId;
    let active = true;
    void loadUnboundCaptures(() => active);
    return () => {
      active = false;
      if (activeAccountUserId.current === accountUserId) {
        activeAccountUserId.current = null;
      }
    };
  }, [accountUserId]);

  function toggleSelection(captureId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(captureId)) next.delete(captureId);
      else next.add(captureId);
      return next;
    });
  }

  async function beginClaim(captureIds: readonly string[] | null, count: number) {
    if (count < 1 || claimingRef.current) return;
    claimingRef.current = true;
    setClaiming(true);
    setError('');
    setMessage('');
    try {
      const claimedCount = await runClaimAfterConfirmation(
        () => requestClaimConfirmation(count, accountEmail),
        () => {
          if (activeAccountUserId.current !== accountUserId) {
            throw new Error('Your signed-in account changed. Review the offline captures again.');
          }
          return claimUnboundCaptures(captureIds, accountUserId);
        },
      );
      if (claimedCount === null) return;

      setMessage(claimedCount === 0
        ? 'No selected captures were available to claim.'
        : `${claimedCount} ${claimedCount === 1 ? 'capture was' : 'captures were'} claimed for this account.`);
      try {
        const remainingCaptures = await getStoredCaptures(null);
        setCaptures(remainingCaptures);
        setSelectedIds(new Set());
        onCapturesChanged(remainingCaptures.length);
      } catch {
        setCaptures([]);
        setSelectedIds(new Set());
        setError('Ownership was updated, but the offline capture list could not be refreshed. Return home and reopen it to try again.');
      }
    } catch (claimError) {
      setError(claimError instanceof Error
        ? claimError.message
        : 'The captures could not be claimed. Please try again.');
    } finally {
      claimingRef.current = false;
      setClaiming(false);
    }
  }

  const noneSelected = selectedIds.size === 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Pressable onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to home">
            <Ionicons name="chevron-back" size={24} color={NAVY} />
          </Pressable>
          <Text style={styles.title}>Claim offline captures</Text>
          <Text style={styles.subtitle}>Tap the photos you want to add to your account.</Text>
        </View>

        <View style={styles.notice}>
          <Ionicons name="shield-checkmark" size={24} color={BLUE} />
          <Text style={styles.noticeText}>
            Claiming permanently links captures to <Text style={styles.bold}>{accountEmail}</Text> on this device. Photos stay stored locally and are not uploaded or deleted.
          </Text>
        </View>

        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}

        {loading ? (
          <View style={styles.state}>
            <ActivityIndicator size="large" color={BLUE} />
            <Text style={styles.stateText}>Checking for offline captures…</Text>
          </View>
        ) : error && captures.length === 0 ? (
          <View style={styles.state}>
            <Ionicons name="cloud-offline-outline" size={52} color={MUTED} />
            <Text style={styles.stateText}>{error}</Text>
            <Pressable onPress={() => void loadUnboundCaptures()} style={[styles.secondaryButton, styles.retry]} accessibilityRole="button">
              <Text style={styles.secondaryText}>Try again</Text>
            </Pressable>
          </View>
        ) : captures.length === 0 ? (
          <View style={styles.state}>
            <Ionicons name="checkmark-circle" size={64} color={CYAN} />
            <Text style={styles.stateText}>There are no unbound offline captures to claim.</Text>
          </View>
        ) : (
          <>
            <ScrollView contentContainerStyle={styles.grid}>
              {captures.map((capture) => {
                const selected = selectedIds.has(capture.captureId);
                const date = new Date(capture.capturedAt);
                return (
                  <Pressable
                    key={capture.captureId}
                    onPress={() => toggleSelection(capture.captureId)}
                    disabled={claiming}
                    style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && styles.pressed]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled: claiming }}
                    accessibilityLabel={`Select capture from ${date.toLocaleString()}`}
                  >
                    <Image source={{ uri: capture.photoUri }} style={styles.photo} resizeMode="cover" />
                    <View style={[styles.check, selected && styles.checkSelected]}>
                      {selected ? <Ionicons name="checkmark" size={18} color="#FFFFFF" /> : null}
                    </View>
                    <View style={styles.cardInfo}>
                      <Text style={styles.cardDate}>{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                      <Text style={styles.cardTime}>{date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <Pressable
                onPress={() => void beginClaim([...selectedIds], selectedIds.size)}
                disabled={claiming || noneSelected}
                style={[styles.secondaryButton, styles.flex, (claiming || noneSelected) && styles.disabled]}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>{claiming ? 'Please wait…' : `Claim selected (${selectedIds.size})`}</Text>
              </Pressable>
              <Pressable
                onPress={() => void beginClaim(null, captures.length)}
                disabled={claiming}
                style={[styles.flex, claiming && styles.disabled]}
                accessibilityRole="button"
              >
                <LinearGradient colors={['#0968B5', '#064A92']} style={styles.primaryButton}>
                  <Text style={styles.primaryText}>{claiming ? 'Please wait…' : `Claim all (${captures.length})`}</Text>
                </LinearGradient>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const shadow = { elevation: 3, shadowColor: '#0D418F', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } };

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#E6F6FD' },
  content: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 600 },
  header: { paddingHorizontal: 20, paddingTop: 36 },
  backButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', marginBottom: 18, ...shadow },
  title: { color: NAVY, fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: MUTED, fontSize: 15, marginTop: 6 },
  notice: { flexDirection: 'row', gap: 12, margin: 20, marginBottom: 12, padding: 16, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.75)' },
  noticeText: { flex: 1, color: NAVY, fontSize: 13, lineHeight: 19 },
  bold: { fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  card: { width: '48%', marginBottom: 14, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 2.5, borderColor: '#FFFFFF', ...shadow },
  cardSelected: { borderColor: CYAN },
  pressed: { opacity: 0.85 },
  photo: { width: '100%', aspectRatio: 1, borderTopLeftRadius: 17, borderTopRightRadius: 17, backgroundColor: '#CFE8F7' },
  check: { position: 'absolute', top: 10, right: 10, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: 'rgba(6,33,74,0.35)', alignItems: 'center', justifyContent: 'center' },
  checkSelected: { backgroundColor: CYAN },
  cardInfo: { paddingHorizontal: 12, paddingVertical: 10 },
  cardDate: { color: NAVY, fontSize: 14, fontWeight: '700' },
  cardTime: { color: MUTED, fontSize: 12, marginTop: 2 },
  state: { flex: 1, padding: 32, alignItems: 'center', justifyContent: 'center', gap: 14 },
  stateText: { color: MUTED, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  error: { paddingHorizontal: 20, paddingVertical: 8, color: '#A52B36', fontSize: 13 },
  message: { marginHorizontal: 20, marginBottom: 10, padding: 12, borderRadius: 14, overflow: 'hidden', backgroundColor: '#DCF5E6', color: '#146C2E', fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, padding: 16, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: '#FFFFFF', ...shadow },
  flex: { flex: 1 },
  primaryButton: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryButton: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E8F3FA', paddingHorizontal: 10 },
  secondaryText: { color: BLUE, fontSize: 14, fontWeight: '700' },
  retry: { paddingHorizontal: 28 },
  disabled: { opacity: 0.5 },
});