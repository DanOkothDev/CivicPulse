import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import type { ReportCategory } from '../../services/apiClient';
import { getStoredCaptures, type StoredCapture } from './captureStorage';
import { isCaptureVisibleToAccount } from './captureOwnership';
import {
  CaptureSubmissionReceiptError,
  getCaptureSubmissionEligibility,
  type CaptureReportSubmissionFields,
  type CaptureReportSubmissionResult,
} from './captureReportSubmissionService';

type MyCapturesScreenProps = {
  onBack: () => void;
  accountUserId: number | null;
  syncRevision: number;
  onRetryCapture: (captureId: string) => Promise<void>;
  onLoadReportCategories: () => Promise<ReportCategory[]>;
  onSubmitCapture: (
    captureId: string,
    fields: CaptureReportSubmissionFields,
  ) => Promise<CaptureReportSubmissionResult>;
};

export default function MyCapturesScreen({
  onBack,
  accountUserId,
  syncRevision,
  onRetryCapture,
  onLoadReportCategories,
  onSubmitCapture,
}: MyCapturesScreenProps) {
  const [captures, setCaptures] = useState<StoredCapture[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<StoredCapture | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryError, setRetryError] = useState('');
  const [retryingCaptureId, setRetryingCaptureId] = useState<string | null>(null);
  const [submissionFormVisible, setSubmissionFormVisible] = useState(false);
  const [categories, setCategories] = useState<ReportCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [submissionError, setSubmissionError] = useState('');
  const [submissionNotice, setSubmissionNotice] = useState('');
  const [submittingCaptureId, setSubmittingCaptureId] = useState<string | null>(null);
  const [expiredCaptureIds, setExpiredCaptureIds] = useState<Set<string>>(() => new Set());
  const [unavailableImages, setUnavailableImages] = useState<Set<string>>(() => new Set());
  const submittingCaptureRef = useRef<string | null>(null);
  const lastAccountUserId = useRef(accountUserId);
  const accountGeneration = useRef(0);
  const captureLoadSequence = useRef(0);
  const retrySequence = useRef(0);
  const categoryLoadSequence = useRef(0);
  const submissionSequence = useRef(0);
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
      submissionSequence.current += 1;
      submittingCaptureRef.current = null;
      setSubmittingCaptureId(null);
    }

    if (accountChanged) {
      lastAccountUserId.current = accountUserId;
      accountGeneration.current += 1;
      captureLoadSequence.current += 1;
      categoryLoadSequence.current += 1;
      setSelectedCapture(null);
      setCaptures([]);
      resetSubmissionForm();
      setExpiredCaptureIds(new Set());
    }
  }, [accountUserId, selectedCaptureId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      captureLoadSequence.current += 1;
      retrySequence.current += 1;
      categoryLoadSequence.current += 1;
      submissionSequence.current += 1;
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

  function resetSubmissionForm() {
    categoryLoadSequence.current += 1;
    setSubmissionFormVisible(false);
    setCategories([]);
    setCategoriesLoading(false);
    setCategoriesError('');
    setSelectedCategoryId(null);
    setDescription('');
    setAddress('');
    setLandmark('');
    setSubmissionError('');
    setSubmissionNotice('');
  }

  function closeCaptureDetails() {
    if (submittingCaptureId !== null) return;
    resetSubmissionForm();
    setSelectedCapture(null);
  }

  function selectCapture(capture: StoredCapture) {
    resetSubmissionForm();
    setSelectedCapture(capture);
  }

  async function loadCategoriesForCapture(capture: StoredCapture) {
    const generation = getCurrentCaptureGeneration(capture.captureId);
    if (generation === null) return;
    const requestId = ++categoryLoadSequence.current;
    const isCurrentRequest = () => (
      categoryLoadSequence.current === requestId
      && isCurrentUiRequest(accountUserId, capture.captureId, generation)
    );
    setCategoriesError('');
    setCategoriesLoading(true);
    try {
      const availableCategories = await onLoadReportCategories();
      if (!isCurrentRequest()) return;
      setCategories(availableCategories);
      if (availableCategories.length === 0) setCategoriesError('No report categories are currently available.');
    } catch (error) {
      if (!isCurrentRequest()) return;
      setCategoriesError(error instanceof Error
        ? error.message
        : 'Report categories could not be loaded. Please try again.');
    } finally {
      if (isCurrentRequest()) setCategoriesLoading(false);
    }
  }

  async function openSubmissionForm(capture: StoredCapture) {
    const generation = getCurrentCaptureGeneration(capture.captureId);
    if (generation === null) return;
    const eligibility = getCaptureSubmissionEligibility(capture, accountUserId);
    if (!eligibility.eligible) return;

    setSubmissionFormVisible(true);
    setCategories([]);
    setCategoriesError('');
    setSubmissionError('');
    setSubmissionNotice('');
    setSelectedCategoryId(null);
    await loadCategoriesForCapture(capture);
  }

  async function submitSelectedCapture(capture: StoredCapture) {
    if (submittingCaptureRef.current === capture.captureId) return;
    const generation = getCurrentCaptureGeneration(capture.captureId);
    if (generation === null) return;
    if (selectedCategoryId === null) {
      setSubmissionError('Choose a report category to continue.');
      return;
    }
    if (description.length > 500 || address.length > 255 || landmark.length > 120) {
      setSubmissionError('Shorten the fields to the character limits shown.');
      return;
    }

    submittingCaptureRef.current = capture.captureId;
    const requestId = ++submissionSequence.current;
    const isCurrentRequest = () => (
      submissionSequence.current === requestId
      && isCurrentUiRequest(accountUserId, capture.captureId, generation)
    );
    setSubmittingCaptureId(capture.captureId);
    setSubmissionError('');
    setSubmissionNotice('');
    try {
      const result = await onSubmitCapture(capture.captureId, {
        category_id: selectedCategoryId,
        description,
        address,
        landmark,
      });
      if (!isCurrentRequest()) return;
      setSubmissionNotice(
        `Report #${result.reportId} was submitted (${result.reportStatus}).`
        + (result.photoCleanupError ? ` ${result.photoCleanupError}` : ''),
      );
      setSelectedCapture((current) => current?.captureId === capture.captureId
        ? { ...current, reportId: result.reportId, reportStatus: result.reportStatus }
        : current);
      categoryLoadSequence.current += 1;
      setSubmissionFormVisible(false);
      await loadCaptures(accountUserId, isCurrentRequest);
    } catch (error) {
      if (error instanceof CaptureSubmissionReceiptError) {
        if (!isCurrentRequest()) return;
        setSubmissionNotice(
          `Report #${error.reportId} was created, but its receipt could not be saved locally. Your photo was preserved. Retry to save the confirmation.`,
        );
        setSubmissionError('');
        return;
      }
      if (!isCurrentRequest()) return;
      const status = typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : null;
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : null;
      if (status === 410 || code === 'draft_expired') {
        setExpiredCaptureIds((current) => new Set(current).add(capture.captureId));
        setSubmissionFormVisible(false);
        setSubmissionError('This private capture draft has expired and cannot be submitted.');
      } else {
        setSubmissionError(error instanceof Error
          ? error.message
          : 'The report could not be submitted. Your capture and photo were preserved.');
      }
    } finally {
      if (isCurrentRequest()) {
        submittingCaptureRef.current = null;
        setSubmittingCaptureId(null);
      }
    }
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
          <Pressable onPress={visibleSelectedCapture ? closeCaptureDetails : onBack} disabled={submittingCaptureId !== null} style={[styles.backButton, submittingCaptureId !== null && styles.buttonDisabled]} accessibilityRole="button" accessibilityLabel={visibleSelectedCapture ? 'Back to captures' : 'Back to camera'}>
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
              {visibleSelectedCapture.draftExpiresAt && (
                <DetailRow
                  label="Private draft expires"
                  value={new Date(visibleSelectedCapture.draftExpiresAt).toLocaleString()}
                />
              )}
              {visibleSelectedCapture.reportId !== null && (
                <>
                  <DetailRow label="Report" value={`#${visibleSelectedCapture.reportId}`} />
                  <DetailRow
                    label="Report status"
                    value={visibleSelectedCapture.reportStatus ?? 'Confirmation unavailable'}
                    last
                  />
                </>
              )}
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
              {visibleSelectedCapture.reportId !== null ? (
                <View style={styles.successNotice}>
                  <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                  <Text style={styles.successNoticeText}>
                    This capture has already been submitted as report #{visibleSelectedCapture.reportId}.
                  </Text>
                </View>
              ) : null}
              {submissionNotice ? (
                <Text accessibilityLiveRegion="polite" style={styles.successNoticeText}>
                  {submissionNotice}
                </Text>
              ) : null}
              {expiredCaptureIds.has(visibleSelectedCapture.captureId) ? (
                <Text style={styles.syncError}>This private capture draft has expired.</Text>
              ) : null}
              {visibleSelectedCapture.reportId === null
                && !submissionFormVisible
                && !expiredCaptureIds.has(visibleSelectedCapture.captureId)
                && (() => {
                  const eligibility = getCaptureSubmissionEligibility(
                    visibleSelectedCapture,
                    accountUserId,
                  );
                  if (eligibility.eligible) {
                    return (
                      <Pressable
                        onPress={() => void openSubmissionForm(visibleSelectedCapture)}
                        style={[styles.submitButton, { marginVertical: 12 }]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.submitButtonText}>Submit as report</Text>
                      </Pressable>
                    );
                  }
                  if (eligibility.reason === 'draft_expired') {
                    return <Text style={styles.syncError}>This private capture draft has expired.</Text>;
                  }
                  if (eligibility.reason === 'location_unavailable') {
                    return <Text style={styles.helperText}>A saved location is required to submit this capture.</Text>;
                  }
                  return null;
                })()}
              {submissionFormVisible && visibleSelectedCapture.reportId === null ? (
                <View style={styles.submissionForm}>
                  <Text style={styles.formTitle}>Create a report</Text>
                  <Text style={styles.helperText}>
                    The original saved location will be used. No new location will be requested.
                  </Text>
                  <Text style={styles.fieldLabel}>Category</Text>
                  {categoriesLoading ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : categoriesError ? (
                    <View>
                      <Text accessibilityLiveRegion="polite" style={styles.syncError}>{categoriesError}</Text>
                      <Pressable
                        onPress={() => void loadCategoriesForCapture(visibleSelectedCapture)}
                        style={styles.retryButton}
                        accessibilityRole="button"
                        accessibilityLabel="Retry loading report categories"
                      >
                        <Text style={styles.retryText}>Retry</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.categoryList}>
                      {categories.map((category) => (
                        <Pressable
                          key={category.id}
                          onPress={() => setSelectedCategoryId(category.id)}
                          disabled={submittingCaptureId === visibleSelectedCapture.captureId}
                          style={[
                            styles.categoryOption,
                            selectedCategoryId === category.id && styles.categoryOptionSelected,
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: selectedCategoryId === category.id }}
                        >
                          <Text style={styles.categoryName}>{category.name}</Text>
                          {selectedCategoryId === category.id
                            ? <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                            : null}
                        </Pressable>
                      ))}
                    </View>
                  )}
                  <Text style={styles.fieldLabel}>Description (500 characters max)</Text>
                  <TextInput
                    value={description}
                    onChangeText={setDescription}
                    editable={submittingCaptureId !== visibleSelectedCapture.captureId}
                    maxLength={500}
                    multiline
                    textAlignVertical="top"
                    style={[styles.textInput, styles.multilineInput]}
                    accessibilityLabel="Report description"
                  />
                  <Text style={styles.characterCount}>{description.length}/500</Text>
                  <Text style={styles.fieldLabel}>Address (255 characters max)</Text>
                  <TextInput
                    value={address}
                    onChangeText={setAddress}
                    editable={submittingCaptureId !== visibleSelectedCapture.captureId}
                    maxLength={255}
                    style={styles.textInput}
                    accessibilityLabel="Report address"
                  />
                  <Text style={styles.characterCount}>{address.length}/255</Text>
                  <Text style={styles.fieldLabel}>Landmark (120 characters max)</Text>
                  <TextInput
                    value={landmark}
                    onChangeText={setLandmark}
                    editable={submittingCaptureId !== visibleSelectedCapture.captureId}
                    maxLength={120}
                    style={styles.textInput}
                    accessibilityLabel="Report landmark"
                  />
                  <Text style={styles.characterCount}>{landmark.length}/120</Text>
                  {submissionError ? (
                    <Text accessibilityLiveRegion="polite" style={styles.syncError}>
                      {submissionError}
                    </Text>
                  ) : null}
                  <View style={styles.formActions}>
                    <Pressable
                      onPress={resetSubmissionForm}
                      disabled={submittingCaptureId === visibleSelectedCapture.captureId}
                      style={styles.cancelButton}
                      accessibilityRole="button"
                    >
                      <Text style={styles.cancelButtonText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void submitSelectedCapture(visibleSelectedCapture)}
                      disabled={submittingCaptureId === visibleSelectedCapture.captureId
                        || categoriesLoading
                        || categories.length === 0}
                      style={[
                        styles.submitButton,
                        (submittingCaptureId === visibleSelectedCapture.captureId
                          || categoriesLoading
                          || categories.length === 0) && styles.buttonDisabled,
                      ]}
                      accessibilityRole="button"
                    >
                      {submittingCaptureId === visibleSelectedCapture.captureId
                        ? <ActivityIndicator color="#FFFFFF" />
                        : <Text style={styles.submitButtonText}>Submit report</Text>}
                    </Pressable>
                  </View>
                </View>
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
  helperText: { color: colors.muted, fontSize: 12, lineHeight: 18, paddingVertical: 8 },
  successNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  successNoticeText: { color: colors.success, fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  submissionForm: { marginVertical: 14, padding: 14, borderRadius: 12, backgroundColor: colors.background },
  formTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 4 },
  fieldLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  categoryList: { gap: 6 },
  categoryOption: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 9, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  categoryOptionSelected: { borderColor: colors.primary, backgroundColor: colors.paleBlue },
  categoryName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  textInput: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9, color: colors.text, backgroundColor: colors.surface, fontSize: 14 },
  multilineInput: { minHeight: 88 },
  characterCount: { color: colors.muted, fontSize: 11, textAlign: 'right', marginTop: 3 },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 14 },
  cancelButton: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  cancelButtonText: { color: colors.primaryDark, fontWeight: '700' },
  submitButton: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.primary },
  submitButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  buttonDisabled: { opacity: 0.55 },
});
