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
import { colors } from '../../theme/colors';
import { claimUnboundCaptures, getStoredCaptures, type StoredCapture } from './captureStorage';
import { runClaimAfterConfirmation } from './captureOwnership';

type ClaimCapturesScreenProps = {
  accountUserId: number;
  accountEmail: string;
  onBack: () => void;
  onCapturesChanged: (unboundCount: number) => void;
};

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

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Pressable onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to home">
            <Ionicons name="arrow-back" size={23} color={colors.primaryDark} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>Claim offline captures</Text>
            <Text style={styles.subtitle}>Choose which captures to associate with your account.</Text>
          </View>
        </View>

        <Text style={styles.explanation}>
          Claiming permanently associates the selected captures with {accountEmail} on this device. This changes ownership only; photos remain stored locally and are not uploaded or deleted.
        </Text>

        {loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Checking for offline captures…</Text>
          </View>
        ) : error && captures.length === 0 ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateText}>{error}</Text>
            <Pressable onPress={() => void loadUnboundCaptures()} style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : captures.length === 0 ? (
          <View style={styles.stateContainer}>
            <Ionicons name="checkmark-circle-outline" size={48} color={colors.primary} />
            <Text style={styles.stateText}>There are no unbound offline captures to claim.</Text>
          </View>
        ) : (
          <>
            <Text style={styles.selectionHint}>
              Select individual captures below, or claim all {captures.length}.
            </Text>
            <ScrollView contentContainerStyle={styles.list}>
              {captures.map((capture) => {
                const selected = selectedIds.has(capture.captureId);
                return (
                  <Pressable
                    key={capture.captureId}
                    onPress={() => toggleSelection(capture.captureId)}
                    disabled={claiming}
                    style={styles.captureRow}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled: claiming }}
                    accessibilityLabel={`Select capture from ${new Date(capture.capturedAt).toLocaleString()}`}
                  >
                    <Image source={{ uri: capture.photoUri }} style={styles.thumbnail} resizeMode="cover" />
                    <Text style={styles.captureDate}>{new Date(capture.capturedAt).toLocaleString()}</Text>
                    <Ionicons
                      name={selected ? 'checkbox' : 'square-outline'}
                      size={25}
                      color={selected ? colors.primary : colors.muted}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
            {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
            <View style={styles.actions}>
              <Pressable
                onPress={() => void beginClaim([...selectedIds], selectedIds.size)}
                disabled={claiming || selectedIds.size === 0}
                style={[styles.secondaryButton, (claiming || selectedIds.size === 0) && styles.disabledButton]}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryButtonText}>
                  {claiming ? 'Please wait…' : `Claim selected (${selectedIds.size})`}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void beginClaim(null, captures.length)}
                disabled={claiming}
                style={[styles.primaryButton, claiming && styles.disabledButton]}
                accessibilityRole="button"
              >
                <Text style={styles.primaryButtonText}>
                  {claiming ? 'Please wait…' : `Claim all (${captures.length})`}
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 600 },
  header: { minHeight: 72, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue },
  headerCopy: { flex: 1, marginLeft: 12 },
  title: { color: colors.text, fontSize: 19, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  explanation: { margin: 16, padding: 14, color: colors.text, fontSize: 14, lineHeight: 21, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  selectionHint: { paddingHorizontal: 16, paddingBottom: 8, color: colors.muted, fontSize: 13 },
  list: { paddingHorizontal: 16, paddingBottom: 12 },
  captureRow: { minHeight: 74, marginBottom: 8, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  thumbnail: { width: 56, height: 56, borderRadius: 8, backgroundColor: colors.paleBlue },
  captureDate: { flex: 1, color: colors.text, fontSize: 13 },
  stateContainer: { flex: 1, padding: 28, alignItems: 'center', justifyContent: 'center', gap: 13 },
  stateText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  error: { paddingHorizontal: 16, paddingBottom: 8, color: '#A52B36', fontSize: 13 },
  message: { paddingHorizontal: 16, paddingBottom: 8, color: colors.primaryDark, fontSize: 13 },
  actions: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  primaryButton: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, paddingHorizontal: 12 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryButton: { minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue, paddingHorizontal: 12 },
  secondaryButtonText: { color: colors.primaryDark, fontSize: 14, fontWeight: '700' },
  disabledButton: { opacity: 0.5 },
});
