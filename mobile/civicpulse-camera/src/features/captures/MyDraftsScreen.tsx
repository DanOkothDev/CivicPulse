import { ComponentProps, useEffect, useRef, useState } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
import { ApiError, type CaptureDraft, type PrivateCapturePhoto, type ReportCategory } from '../../services/apiClient';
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

type IconName = ComponentProps<typeof Ionicons>['name'];

const NAVY = '#06214A';
const BLUE = '#0859A8';
const CYAN = '#0CB8E0';
const MUTED = '#5B7189';
const RED = '#A52B36';
const GREEN = '#146C2E';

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
  const submitDisabled = submitting || categoriesLoading || categories.length === 0 || submissionExpired;
  const refresh = (
    <RefreshControl refreshing={refreshing} onRefresh={() => void loadDrafts(accountUserId, token, true)} />
  );

  const primary = (label: string, onPress: () => void, disabled = false, busy = false) => (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.buttonWrap, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={label}>
      <LinearGradient colors={['#0968B5', '#064A92']} style={styles.button}>
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>{label}</Text>}
      </LinearGradient>
    </Pressable>
  );
  const secondary = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={[styles.button, styles.secondaryButton]} accessibilityRole="button">
      <Text style={styles.secondaryText}>{label}</Text>
    </Pressable>
  );
  const stateIcon = (name: IconName, color = BLUE) => (
    <View style={styles.stateIcon}>
      <Ionicons name={name} size={40} color={color} />
    </View>
  );
  const successCard = (text: string) => (
    <View style={styles.successCard}>
      <Ionicons name="checkmark-circle" size={24} color={GREEN} />
      <Text accessibilityLiveRegion="polite" style={styles.successText}>{text}</Text>
    </View>
  );
  const field = (label: string, value: string, onChange: (next: string) => void, max: number, multiline = false) => (
    <View>
      <View style={styles.fieldHeader}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.count}>{value.length}/{max}</Text>
      </View>
      <TextInput value={value} onChangeText={onChange} editable={!submitting} maxLength={max} multiline={multiline} style={[styles.input, multiline && styles.multiline]} accessibilityLabel={`Report ${label.toLowerCase()}`} />
    </View>
  );

  function renderDetail(draft: CaptureDraft) {
    const confidence = draft.ai_confidence !== null ? ` · ${Math.round(draft.ai_confidence * 100)}%` : '';
    const aiName = draft.ai_category?.name ?? draft.ai_class_name;
    const hasLocation = draft.latitude !== null && draft.longitude !== null;
    const details: [IconName, string, string | null][] = [
      ['calendar-outline', 'Created', new Date(draft.created_at).toLocaleString()],
      ['hourglass-outline', 'Expires', new Date(draft.expires_at).toLocaleString()],
      ['pricetag-outline', 'Draft category', draft.category?.name ?? null],
      ['location-outline', 'Coordinates', hasLocation ? `${draft.latitude!.toFixed(6)}, ${draft.longitude!.toFixed(6)}` : null],
      ['locate-outline', 'Location accuracy', draft.accuracy !== null ? `±${Math.round(draft.accuracy)} m` : null],
      ['sparkles-outline', draft.ai_category ? 'AI-detected category' : 'AI classification', aiName ? `${aiName}${confidence}` : null],
      ['chatbox-outline', 'Draft note', draft.description || null],
    ];

    return (
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.photoContainer}>
          {photo ? (
            <Pressable onPress={() => setPhotoExpanded(true)} accessibilityRole="button" accessibilityLabel="Inspect original capture photo">
              <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="cover" />
              <View style={styles.expandChip}>
                <Ionicons name="expand" size={18} color="#FFFFFF" />
              </View>
            </Pressable>
          ) : (
            <View style={styles.photoState}>
              {photoLoading ? (
                <>
                  <ActivityIndicator size="large" color={BLUE} />
                  <Text style={styles.stateText}>Loading original photo…</Text>
                </>
              ) : (
                <>
                  <Ionicons name="image-outline" size={42} color={MUTED} />
                  <Text style={styles.stateText}>{photoError || 'Original photo unavailable.'}</Text>
                  {photoSessionExpired ? secondary('Sign in again', onSignIn) : null}
                  {secondary('Retry photo', () => void loadPhoto(draft))}
                </>
              )}
            </View>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Private draft · awaiting your review</Text>
          </View>
          <Text style={styles.cardHeading}>Captured {new Date(draft.captured_at).toLocaleString()}</Text>
          {details.map(([icon, label, value]) => (value ? (
            <View key={label} style={styles.detailRow}>
              <View style={styles.detailIcon}>
                <Ionicons name={icon} size={18} color={BLUE} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.meta}>{label}</Text>
                <Text style={styles.detailValue}>{value}</Text>
              </View>
            </View>
          ) : null))}
        </View>
        {!hasLocation ? <Text style={styles.errorText}>No saved location is available for this draft.</Text> : null}

        {submittedReportId !== null ? (
          successCard(submissionNotice || `Report #${submittedReportId} was submitted.`)
        ) : (
          <View style={styles.card}>
            <Text style={styles.formTitle}>Submit as an official report</Text>
            <Text style={styles.helper}>Review the details, select a category, then deliberately submit this draft. It will not be published until you submit.</Text>
            {submissionNotice ? successCard(submissionNotice) : null}
            <Text style={[styles.fieldLabel, styles.categoryLabel]}>Category</Text>
            {categoriesLoading ? (
              <ActivityIndicator color={BLUE} />
            ) : categoriesError ? (
              <View>
                <Text accessibilityLiveRegion="polite" style={styles.errorText}>{categoriesError}</Text>
                {secondary('Retry categories', () => void loadCategories())}
              </View>
            ) : (
              <View style={styles.chips}>
                {categories.map((category) => {
                  const selected = selectedCategoryId === category.id;
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => setSelectedCategoryId(category.id)}
                      disabled={submitting}
                      style={[styles.chip, selected && styles.chipSelected]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                    >
                      {selected ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{category.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {field('Description', description, setDescription, 500, true)}
            {field('Address', address, setAddress, 255)}
            {field('Landmark', landmark, setLandmark, 120)}
            {submissionError ? <Text accessibilityLiveRegion="polite" style={styles.errorText}>{submissionError}</Text> : null}
            {primary('Submit Report', () => void submitDraft(), submitDisabled, submitting)}
          </View>
        )}
      </ScrollView>
    );
  }

  function renderBody() {
    if (sessionRequired) {
      return (
        <View style={styles.state}>
          {stateIcon('lock-closed')}
          <Text style={styles.stateTitle}>Sign in to view your private drafts</Text>
          {primary('Sign in', onSignIn)}
        </View>
      );
    }
    if (selectedDraft) return renderDetail(selectedDraft);
    if (loading) {
      return (
        <View style={styles.state}>
          <ActivityIndicator size="large" color={BLUE} />
          <Text style={styles.stateText}>Loading your private drafts…</Text>
        </View>
      );
    }
    if (loadError) {
      return (
        <View style={styles.state}>
          {stateIcon('alert-circle', RED)}
          <Text accessibilityLiveRegion="polite" style={styles.stateText}>{loadError}</Text>
          {loadError.includes('Sign in again') ? secondary('Sign in again', onSignIn) : null}
          {primary('Retry', () => void loadDrafts(accountUserId, token))}
        </View>
      );
    }
    if (drafts.length === 0) {
      return (
        <ScrollView contentContainerStyle={styles.state} refreshControl={refresh}>
          {stateIcon('document-text')}
          <Text style={styles.stateTitle}>No private drafts</Text>
          <Text style={styles.stateText}>Uploaded captures that are still within their review period will appear here. Drafts are not official reports.</Text>
        </ScrollView>
      );
    }
    return (
      <ScrollView contentContainerStyle={styles.page} refreshControl={refresh}>
        {drafts.map((draft) => (
          <Pressable
            key={draft.id}
            onPress={() => selectDraft(draft)}
            style={({ pressed }) => [styles.card, styles.draftCard, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Review private draft captured ${new Date(draft.captured_at).toLocaleString()}`}
          >
            <LinearGradient colors={['#12C6E4', '#0968B5']} style={styles.draftIcon}>
              <Ionicons name="document-text" size={28} color="#FFFFFF" />
            </LinearGradient>
            <View style={styles.flex}>
              <Text style={styles.cardHeading}>{draft.ai_category?.name ?? draft.ai_class_name ?? 'Private capture draft'}</Text>
              <Text style={styles.meta}>Captured {new Date(draft.captured_at).toLocaleString()}</Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>Expires {new Date(draft.expires_at).toLocaleDateString()}</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color={NAVY} />
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          {selectedDraft ? (
            <Pressable onPress={closeDraft} disabled={submitting} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to drafts">
              <Ionicons name="chevron-back" size={24} color={NAVY} />
            </Pressable>
          ) : null}
          <Text style={styles.title}>{selectedDraft ? 'Review Draft' : 'My Drafts'}</Text>
          {!selectedDraft ? <Text style={styles.subtitle}>Private captures awaiting your review</Text> : null}
        </View>
        {renderBody()}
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

const shadow = { elevation: 3, shadowColor: '#0D418F', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } };

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#E6F6FD' },
  content: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 8 },
  backButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', marginBottom: 16, ...shadow },
  title: { color: NAVY, fontSize: 28, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: MUTED, fontSize: 15, marginTop: 4 },
  page: { padding: 20, paddingTop: 12, gap: 14 },
  card: { padding: 16, borderRadius: 22, backgroundColor: '#FFFFFF', ...shadow },
  draftCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pressed: { opacity: 0.85 },
  draftIcon: { width: 58, height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  cardHeading: { color: NAVY, fontSize: 16, fontWeight: '800', marginBottom: 4 },
  meta: { color: MUTED, fontSize: 12 },
  badge: { alignSelf: 'flex-start', marginTop: 6, marginBottom: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#E0F5FC' },
  badgeText: { color: BLUE, fontSize: 11, fontWeight: '700' },
  photoContainer: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  photo: { height: 300, width: '100%' },
  expandChip: { position: 'absolute', right: 12, bottom: 12, padding: 9, borderRadius: 14, backgroundColor: 'rgba(6,33,74,0.8)' },
  photoState: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 18 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  detailIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF5FD' },
  detailValue: { color: NAVY, fontSize: 14, fontWeight: '700', marginTop: 2 },
  formTitle: { color: NAVY, fontSize: 19, fontWeight: '800' },
  helper: { color: MUTED, fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 4 },
  fieldHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 7 },
  fieldLabel: { color: NAVY, fontSize: 13, fontWeight: '700' },
  categoryLabel: { marginTop: 12, marginBottom: 8 },
  count: { color: MUTED, fontSize: 11 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: 21, backgroundColor: '#EAF5FD' },
  chipSelected: { backgroundColor: BLUE },
  chipText: { color: NAVY, fontSize: 13, fontWeight: '600' },
  chipTextSelected: { color: '#FFFFFF' },
  input: { minHeight: 48, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, color: NAVY, backgroundColor: '#F2F8FD', borderWidth: 1, borderColor: '#DCEAF5', fontSize: 14 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  errorText: { color: RED, fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  buttonWrap: { alignSelf: 'stretch', marginTop: 16 },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryButton: { minHeight: 44, marginTop: 8, backgroundColor: '#E0F0FA' },
  secondaryText: { color: BLUE, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  state: { flexGrow: 1, padding: 32, alignItems: 'center', justifyContent: 'center', gap: 12 },
  stateIcon: { width: 88, height: 88, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', ...shadow },
  stateTitle: { color: NAVY, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  stateText: { color: MUTED, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  successCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, padding: 14, borderRadius: 16, backgroundColor: '#DCF5E6' },
  successText: { flex: 1, color: GREEN, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  modal: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  modalClose: { position: 'absolute', top: 45, right: 18, zIndex: 1, padding: 8 },
  expandedPhoto: { width: '100%', height: '85%' },
});