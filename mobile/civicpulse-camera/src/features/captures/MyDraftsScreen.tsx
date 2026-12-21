import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiError, type CaptureDraft, type PrivateCapturePhoto, type ReportCategory } from '../../services/apiClient';
import { colors } from '../../theme/colors';
import {
  CaptureSubmissionReceiptError,
  type CaptureReportSubmissionFields,
  type CaptureReportSubmissionResult,
} from './captureReportSubmissionService';

type MyDraftsScreenProps = {
  accountUserId: number | null;
  token: string | null;
  onLoadDrafts: (token: string) => Promise<CaptureDraft[]>;
  onLoadPhoto: (token: string, captureId: string) => Promise<PrivateCapturePhoto>;
  onLoadCategories: () => Promise<ReportCategory[]>;
  onSubmitCapture: (
    captureId: string,
    fields: CaptureReportSubmissionFields,
  ) => Promise<CaptureReportSubmissionResult>;
  onSignIn: () => void;
};

export default function MyDraftsScreen({
  accountUserId,
  token,
  onLoadDrafts,
  onLoadPhoto,
  onLoadCategories,
  onSubmitCapture,
  onSignIn,
}: MyDraftsScreenProps) {
  const [drafts, setDrafts] = useState<CaptureDraft[]>([]);
  const [selectedDraft, setSelectedDraft] = useState<CaptureDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [photo, setPhoto] = useState<PrivateCapturePhoto | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoSessionExpired, setPhotoSessionExpired] = useState(false);
  const [photoExpanded, setPhotoExpanded] = useState(false);
  const [categories, setCategories] = useState<ReportCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [submissionError, setSubmissionError] = useState('');
  const [submissionNotice, setSubmissionNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedReportId, setSubmittedReportId] = useState<number | null>(null);
  const [submissionExpired, setSubmissionExpired] = useState(false);
  const mounted = useRef(true);
  const context = useRef({ accountUserId, token });
  const selectedDraftRef = useRef<CaptureDraft | null>(null);
  const listSequence = useRef(0);
  const photoSequence = useRef(0);
  const categorySequence = useRef(0);
  const submissionSequence = useRef(0);
  const submittingRef = useRef(false);
  const photoRef = useRef<PrivateCapturePhoto | null>(null);

  function isCurrentContext(userId: number | null, requestToken: string | null): boolean {
    return mounted.current
      && context.current.accountUserId === userId
      && context.current.token === requestToken;
  }

  function clearPhoto() {
    const previous = photoRef.current;
    photoRef.current = null;
    setPhoto(null);
    if (previous) previous.cleanup();
  }

  async function loadDrafts(userId: number | null, requestToken: string | null, isRefresh = false) {
    const requestId = ++listSequence.current;
    const isCurrent = () => (
      isCurrentContext(userId, requestToken)
      && requestId === listSequence.current
    );
    if (userId === null || requestToken === null) {
      if (isCurrent()) {
        setDrafts([]);
        setLoadError('');
        setLoading(false);
        setRefreshing(false);
      }
      return;
    }

    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError('');
    try {
      const result = await onLoadDrafts(requestToken);
      if (isCurrent()) setDrafts(result);
    } catch (error) {
      if (isCurrent()) {
        setLoadError(error instanceof ApiError && error.status === 401
          ? 'Your resident session has expired. Sign in again to view private drafts.'
          : error instanceof Error
            ? error.message
            : 'Your private drafts could not be loaded. Please try again.');
      }
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    context.current = { accountUserId, token };
    listSequence.current += 1;
    photoSequence.current += 1;
    categorySequence.current += 1;
    submissionSequence.current += 1;
    submittingRef.current = false;
    selectedDraftRef.current = null;
    clearPhoto();
    setSelectedDraft(null);
    setDrafts([]);
    setCategories([]);
    setCategoriesLoading(false);
    setCategoriesError('');
    setPhotoLoading(false);
    setRefreshing(false);
    setSubmitting(false);
    setSubmissionError('');
    setSubmissionNotice('');
    setSubmittedReportId(null);
    setSubmissionExpired(false);
    setLoading(true);
    if (accountUserId === null || token === null) {
      setLoading(false);
      return;
    }
    void loadDrafts(accountUserId, token);
  }, [accountUserId, token]);

  useEffect(() => () => {
    mounted.current = false;
    listSequence.current += 1;
    photoSequence.current += 1;
    categorySequence.current += 1;
    submissionSequence.current += 1;
    photoRef.current?.cleanup();
    photoRef.current = null;
  }, []);

  async function loadPhoto(draft: CaptureDraft) {
    const requestToken = token;
    if (requestToken === null || !isCurrentContext(accountUserId, requestToken)) return;
    const requestId = ++photoSequence.current;
    const isCurrent = () => (
      requestId === photoSequence.current
      && isCurrentContext(accountUserId, requestToken)
      && selectedDraftRef.current?.capture_id === draft.capture_id
    );
    setPhotoError('');
    setPhotoSessionExpired(false);
    setPhotoLoading(true);
    clearPhoto();
    try {
      const downloaded = await onLoadPhoto(requestToken, draft.capture_id);
      if (!isCurrent()) {
        downloaded.cleanup();
        return;
      }
      photoRef.current = downloaded;
      setPhoto(downloaded);
    } catch (error) {
      if (isCurrent()) {
        setPhotoSessionExpired(error instanceof ApiError && error.status === 401);
        setPhotoError(error instanceof Error
          ? error.message
          : 'The original photo could not be loaded. Please retry.');
      }
    } finally {
      if (isCurrent()) setPhotoLoading(false);
    }
  }

  async function loadCategories() {
    const draft = selectedDraftRef.current;
    if (!draft || accountUserId === null || token === null) return;
    const requestId = ++categorySequence.current;
    const requestToken = token;
    const isCurrent = () => (
      mounted.current
      && requestId === categorySequence.current
      && isCurrentContext(accountUserId, requestToken)
      && selectedDraftRef.current?.capture_id === draft.capture_id
    );
    setCategoriesLoading(true);
    setCategoriesError('');
    try {
      const result = await onLoadCategories();
      if (!isCurrent()) return;
      setCategories(result);
      const preferredCategoryId = draft.category?.id ?? draft.ai_category?.id ?? null;
      setSelectedCategoryId(
        preferredCategoryId !== null && result.some((item) => item.id === preferredCategoryId)
          ? preferredCategoryId
          : result[0]?.id ?? null,
      );
      if (result.length === 0) setCategoriesError('No report categories are currently available.');
    } catch (error) {
      if (!isCurrent()) return;
      setCategoriesError(error instanceof Error
        ? error.message
        : 'Report categories could not be loaded. Please try again.');
    } finally {
      if (isCurrent()) setCategoriesLoading(false);
    }
  }

  function selectDraft(draft: CaptureDraft) {
    photoSequence.current += 1;
    categorySequence.current += 1;
    submissionSequence.current += 1;
    submittingRef.current = false;
    setSubmitting(false);
    selectedDraftRef.current = draft;
    clearPhoto();
    setSelectedDraft(draft);
    setPhotoError('');
    setPhotoSessionExpired(false);
    setCategories([]);
    setCategoriesError('');
    setSelectedCategoryId(draft.category?.id ?? draft.ai_category?.id ?? null);
    setDescription(draft.description ?? '');
    setAddress(draft.address ?? '');
    setLandmark(draft.landmark ?? '');
    setSubmissionError('');
    setSubmissionNotice('');
    setSubmittedReportId(null);
    setSubmissionExpired(false);
    void loadPhoto(draft);
    void loadCategories();
  }

  function closeDraft() {
    if (submittingRef.current) return;
    selectedDraftRef.current = null;
    photoSequence.current += 1;
    categorySequence.current += 1;
    submissionSequence.current += 1;
    submittingRef.current = false;
    setSubmitting(false);
    clearPhoto();
    setSelectedDraft(null);
    setCategories([]);
    setCategoriesError('');
    setSubmissionError('');
    setSubmissionNotice('');
  }

  async function submitDraft() {
    const draft = selectedDraftRef.current;
    if (!draft || submittingRef.current || selectedCategoryId === null) {
      if (selectedCategoryId === null) setSubmissionError('Choose a report category to continue.');
      return;
    }
    if (draft.latitude === null || draft.longitude === null) {
      setSubmissionError('This draft has no saved location and cannot be submitted as a report.');
      return;
    }
    if (description.length > 500 || address.length > 255 || landmark.length > 120) {
      setSubmissionError('Shorten the fields to the character limits shown.');
      return;
    }
    const requestId = ++submissionSequence.current;
    const requestToken = token;
    const userId = accountUserId;
    const isCurrent = () => (
      requestId === submissionSequence.current
      && isCurrentContext(userId, requestToken)
      && selectedDraftRef.current?.capture_id === draft.capture_id
    );
    submittingRef.current = true;
    setSubmitting(true);
    setSubmissionError('');
    setSubmissionNotice('');
    try {
      const result = await onSubmitCapture(draft.capture_id, {
        category_id: selectedCategoryId,
        description,
        address,
        landmark,
      });
      if (!isCurrent()) return;
      setSubmittedReportId(result.reportId);
      setSubmissionNotice(
        `Report #${result.reportId} was submitted (${result.reportStatus}).`
        + (result.photoCleanupError ? ` ${result.photoCleanupError}` : ''),
      );
      void loadDrafts(userId, requestToken, true);
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof CaptureSubmissionReceiptError) {
        setSubmissionNotice(
          `Report #${error.reportId} was created, but its receipt could not be saved locally. Your photo was preserved.`,
        );
        return;
      }
      const status = typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : null;
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : null;
      if (status === 410 || code === 'draft_expired') {
        setSubmissionExpired(true);
        setSubmissionError('This private draft has expired and cannot be submitted.');
        void loadDrafts(userId, requestToken, true);
      } else {
        setSubmissionError(error instanceof Error
          ? error.message
          : 'The report could not be submitted. Your original photo was preserved.');
      }
    } finally {
      if (isCurrent()) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  }

  const sessionRequired = accountUserId === null || token === null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          {selectedDraft ? (
            <Pressable onPress={closeDraft} disabled={submitting} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to drafts">
              <Ionicons name="arrow-back" size={23} color={colors.primaryDark} />
            </Pressable>
          ) : null}
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{selectedDraft ? 'Review Draft' : 'My Drafts'}</Text>
            {!selectedDraft ? <Text style={styles.subtitle}>Private captures awaiting your review</Text> : null}
          </View>
        </View>

        {sessionRequired ? (
          <View style={styles.stateContainer}>
            <Ionicons name="lock-closed-outline" size={46} color={colors.primary} />
            <Text style={styles.stateTitle}>Sign in to view your private drafts</Text>
            <Pressable onPress={onSignIn} style={styles.primaryButton} accessibilityRole="button">
              <Text style={styles.primaryButtonText}>Sign in</Text>
            </Pressable>
          </View>
        ) : selectedDraft ? (
          <ScrollView contentContainerStyle={styles.detailContent}>
            <View style={styles.photoContainer}>
              {photo ? (
                <Pressable onPress={() => setPhotoExpanded(true)} accessibilityRole="button" accessibilityLabel="Inspect original capture photo">
                  <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="contain" />
                </Pressable>
              ) : photoLoading ? (
                <View style={styles.photoState}>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={styles.stateText}>Loading original photo…</Text>
                </View>
              ) : (
                <View style={styles.photoState}>
                  <Ionicons name="image-outline" size={42} color={colors.muted} />
                  <Text style={styles.stateText}>{photoError || 'Original photo unavailable.'}</Text>
                  {photoSessionExpired ? (
                    <Pressable onPress={onSignIn} style={styles.secondaryButton} accessibilityRole="button">
                      <Text style={styles.secondaryButtonText}>Sign in again</Text>
                    </Pressable>
                  ) : null}
                  <Pressable onPress={() => void loadPhoto(selectedDraft)} style={styles.primaryButton} accessibilityRole="button">
                    <Text style={styles.primaryButtonText}>Retry photo</Text>
                  </Pressable>
                </View>
              )}
            </View>
            <Text style={styles.detailDate}>Captured {new Date(selectedDraft.captured_at).toLocaleString()}</Text>
            <View style={styles.detailsCard}>
              <DetailRow label="Draft status" value="Private draft · awaiting your review" />
              <DetailRow label="Created" value={new Date(selectedDraft.created_at).toLocaleString()} />
              {selectedDraft.category ? (
                <DetailRow label="Draft category" value={selectedDraft.category.name} />
              ) : null}
              <DetailRow label="Expires" value={new Date(selectedDraft.expires_at).toLocaleString()} last={selectedDraft.latitude === null && selectedDraft.longitude === null && selectedDraft.ai_category === null && selectedDraft.ai_class_name === null} />
              {selectedDraft.latitude !== null && selectedDraft.longitude !== null ? (
                <DetailRow
                  label="Coordinates"
                  value={`${selectedDraft.latitude.toFixed(6)}, ${selectedDraft.longitude.toFixed(6)}`}
                  last={selectedDraft.accuracy === null && selectedDraft.ai_category === null && selectedDraft.ai_class_name === null}
                />
              ) : null}
              {selectedDraft.accuracy !== null ? (
                <DetailRow
                  label="Location accuracy"
                  value={`±${Math.round(selectedDraft.accuracy)} m`}
                  last={selectedDraft.ai_category === null && selectedDraft.ai_class_name === null}
                />
              ) : null}
              {selectedDraft.ai_category ? (
                <DetailRow
                  label="AI-detected category"
                  value={`${selectedDraft.ai_category.name}${selectedDraft.ai_confidence !== null ? ` · ${Math.round(selectedDraft.ai_confidence * 100)}%` : ''}`}
                  last
                />
              ) : selectedDraft.ai_class_name ? (
                <DetailRow
                  label="AI classification"
                  value={`${selectedDraft.ai_class_name}${selectedDraft.ai_confidence !== null ? ` · ${Math.round(selectedDraft.ai_confidence * 100)}%` : ''}`}
                  last
                />
              ) : null}
              {selectedDraft.description ? <DetailRow label="Draft note" value={selectedDraft.description} /> : null}
            </View>
            {selectedDraft.latitude === null || selectedDraft.longitude === null ? (
              <Text style={styles.errorText}>No saved location is available for this draft.</Text>
            ) : null}

            {submittedReportId !== null ? (
              <View style={styles.successCard}>
                <Ionicons name="checkmark-circle" size={22} color={colors.success} />
                <Text accessibilityLiveRegion="polite" style={styles.successText}>
                  {submissionNotice || `Report #${submittedReportId} was submitted.`}
                </Text>
              </View>
            ) : (
              <View style={styles.form}>
                <Text style={styles.formTitle}>Submit as an official report</Text>
                <Text style={styles.helperText}>Review the details, select a category, then deliberately submit this draft. It will not be published until you submit.</Text>
                {submissionNotice ? (
                  <View style={styles.successCard}>
                    <Ionicons name="checkmark-circle" size={22} color={colors.success} />
                    <Text accessibilityLiveRegion="polite" style={styles.successText}>{submissionNotice}</Text>
                  </View>
                ) : null}
                <Text style={styles.fieldLabel}>Category</Text>
                {categoriesLoading ? (
                  <ActivityIndicator color={colors.primary} />
                ) : categoriesError ? (
                  <View>
                    <Text accessibilityLiveRegion="polite" style={styles.errorText}>{categoriesError}</Text>
                    <Pressable onPress={() => void loadCategories()} style={styles.secondaryButton} accessibilityRole="button">
                      <Text style={styles.secondaryButtonText}>Retry categories</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.categoryList}>
                    {categories.map((category) => (
                      <Pressable
                        key={category.id}
                        onPress={() => setSelectedCategoryId(category.id)}
                        disabled={submitting}
                        style={[styles.categoryOption, selectedCategoryId === category.id && styles.categorySelected]}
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
                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput value={description} onChangeText={setDescription} editable={!submitting} maxLength={500} multiline style={[styles.input, styles.multiline]} accessibilityLabel="Report description" />
                <Text style={styles.characterCount}>{description.length}/500</Text>
                <Text style={styles.fieldLabel}>Address</Text>
                <TextInput value={address} onChangeText={setAddress} editable={!submitting} maxLength={255} style={styles.input} accessibilityLabel="Report address" />
                <Text style={styles.characterCount}>{address.length}/255</Text>
                <Text style={styles.fieldLabel}>Landmark</Text>
                <TextInput value={landmark} onChangeText={setLandmark} editable={!submitting} maxLength={120} style={styles.input} accessibilityLabel="Report landmark" />
                <Text style={styles.characterCount}>{landmark.length}/120</Text>
                {submissionError ? <Text accessibilityLiveRegion="polite" style={styles.errorText}>{submissionError}</Text> : null}
                <Pressable
                  onPress={() => void submitDraft()}
                  disabled={submitting || categoriesLoading || categories.length === 0 || submissionExpired}
                  style={[styles.primaryButton, (submitting || categoriesLoading || categories.length === 0 || submissionExpired) && styles.disabled]}
                  accessibilityRole="button"
                >
                  {submitting
                    ? <ActivityIndicator color="#FFFFFF" />
                    : <Text style={styles.primaryButtonText}>Submit Report</Text>}
                </Pressable>
              </View>
            )}
          </ScrollView>
        ) : loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Loading your private drafts…</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Ionicons name="alert-circle-outline" size={42} color="#A52B36" />
            <Text accessibilityLiveRegion="polite" style={styles.stateText}>{loadError}</Text>
            {loadError.includes('Sign in again') ? (
              <Pressable onPress={onSignIn} style={styles.secondaryButton} accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Sign in again</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => void loadDrafts(accountUserId, token)} style={styles.primaryButton} accessibilityRole="button">
              <Text style={styles.primaryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : drafts.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.stateContainer}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadDrafts(accountUserId, token, true)} />}
          >
            <Ionicons name="document-text-outline" size={54} color={colors.primary} />
            <Text style={styles.stateTitle}>No private drafts</Text>
            <Text style={styles.stateText}>Uploaded captures that are still within their review period will appear here. Drafts are not official reports.</Text>
          </ScrollView>
        ) : (
          <ScrollView
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadDrafts(accountUserId, token, true)} />}
          >
            {drafts.map((draft) => (
              <Pressable key={draft.id} onPress={() => selectDraft(draft)} style={styles.draftCard} accessibilityRole="button" accessibilityLabel={`Review private draft captured ${new Date(draft.captured_at).toLocaleString()}`}>
                <View style={styles.draftIcon}>
                  <Ionicons name="image-outline" size={25} color={colors.primary} />
                </View>
                <View style={styles.draftCopy}>
                  <Text style={styles.draftTitle}>{draft.ai_category?.name ?? draft.ai_class_name ?? 'Private capture draft'}</Text>
                  <Text style={styles.draftStatus}>Private draft · awaiting review</Text>
                  <Text style={styles.draftDate}>Captured {new Date(draft.captured_at).toLocaleString()}</Text>
                  <Text style={styles.draftDate}>Expires {new Date(draft.expires_at).toLocaleString()}</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>

      <Modal visible={photoExpanded && photo !== null} transparent animationType="fade" onRequestClose={() => setPhotoExpanded(false)}>
        <View style={styles.modal}>
          <Pressable onPress={() => setPhotoExpanded(false)} style={styles.modalClose} accessibilityRole="button" accessibilityLabel="Close photo preview">
            <Ionicons name="close" size={27} color="#FFFFFF" />
          </Pressable>
          {photo ? <Image source={{ uri: photo.uri }} style={styles.expandedPhoto} resizeMode="contain" /> : null}
        </View>
      </Modal>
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
  content: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  header: { minHeight: 72, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue, marginRight: 12 },
  headerCopy: { flex: 1 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  stateContainer: { flexGrow: 1, padding: 28, alignItems: 'center', justifyContent: 'center', gap: 13 },
  stateTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  stateText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  list: { padding: 14, gap: 10 },
  draftCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  draftIcon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue },
  draftCopy: { flex: 1, gap: 3 },
  draftTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  draftStatus: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  draftDate: { color: colors.muted, fontSize: 11 },
  detailContent: { padding: 16, paddingBottom: 28, gap: 12 },
  photoContainer: { minHeight: 230, backgroundColor: '#07131D', borderRadius: 12, overflow: 'hidden' },
  photo: { height: 300, width: '100%' },
  photoState: { flex: 1, minHeight: 230, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 18 },
  detailDate: { color: colors.text, fontSize: 15, fontWeight: '700' },
  detailsCard: { paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  detailRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  lastDetailRow: { borderBottomWidth: 0 },
  detailLabel: { color: colors.muted, fontSize: 13, flexShrink: 0 },
  detailValue: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  form: { padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  formTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  helperText: { color: colors.muted, fontSize: 12, lineHeight: 18, paddingVertical: 8 },
  fieldLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  categoryList: { gap: 6 },
  categoryOption: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 9, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  categorySelected: { borderColor: colors.primary, backgroundColor: colors.paleBlue },
  categoryName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9, color: colors.text, backgroundColor: colors.surface, fontSize: 14 },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  characterCount: { color: colors.muted, fontSize: 11, textAlign: 'right', marginTop: 3 },
  errorText: { color: '#A52B36', fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  primaryButton: { minHeight: 44, paddingHorizontal: 17, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryButton: { minHeight: 40, paddingHorizontal: 15, paddingVertical: 9, borderRadius: 10, backgroundColor: colors.paleBlue, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  secondaryButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  successCard: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 13, borderRadius: 12, backgroundColor: colors.successBackground },
  successText: { flex: 1, color: colors.success, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  modal: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  modalClose: { position: 'absolute', top: 45, right: 18, zIndex: 1, padding: 8 },
  expandedPhoto: { width: '100%', height: '85%' },
});
