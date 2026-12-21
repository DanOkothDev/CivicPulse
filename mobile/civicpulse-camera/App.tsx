import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import * as Network from 'expo-network';
import CameraScreen from './src/features/camera/CameraScreen';
import type { CaptureMetadata } from './src/features/camera/types';
import HomeScreen from './src/features/home/HomeScreen';
import MyDraftsScreen from './src/features/captures/MyDraftsScreen';
import {
  claimPendingCapture,
  getPendingCaptureCount,
  getPendingCaptures,
  getStoredCapture,
  getCaptureSyncSummary,
  getUnboundCaptureCount,
  initializeCaptureStorage,
  markCaptureFailed,
  markCaptureSubmitted,
  markCaptureUploaded,
  recoverInterruptedUploads,
  returnCaptureToPending,
  deleteCapturePhotoAfterSubmission,
  retryFailedCapture,
  retryFailedCaptures,
  saveCapture,
} from './src/features/captures/captureStorage';
import MyCapturesScreen from './src/features/captures/MyCapturesScreen';
import MyReportsScreen from './src/features/reports/MyReportsScreen';
import ResidentTabBar from './src/features/navigation/ResidentTabBar';
import type { ResidentTab } from './src/features/navigation/residentNavigation';
import {
  CaptureReportSubmissionService,
  type CaptureReportSubmissionFields,
} from './src/features/captures/captureReportSubmissionService';
import ClaimCapturesScreen from './src/features/captures/ClaimCapturesScreen';
import { CaptureSyncService, type CaptureSyncSnapshot } from './src/features/captures/captureSyncService';
import SignInScreen from './src/features/auth/SignInScreen';
import { AuthService, AuthSessionError } from './src/features/auth/authService';
import type { AuthSession } from './src/features/auth/authService';
import { secureTokenStorage } from './src/features/auth/secureTokenStorage';
import { api } from './src/services/apiClient';

function isUnauthorized(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'status' in error
    && error.status === 401;
}

export default function App() {
  const [screen, setScreen] = useState<ResidentTab | 'camera' | 'sign-in' | 'claim'>('home');
  const [notice, setNotice] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [homeCounts, setHomeCounts] = useState<{
    accountUserId: number;
    draftsCount: number | null;
    reportsCount: number | null;
  } | null>(null);
  const [unboundCaptureCount, setUnboundCaptureCount] = useState(0);
  const [storageReady, setStorageReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authStatus, setAuthStatus] = useState<'restoring' | 'signed-out' | 'signed-in'>('restoring');
  const [authMessage, setAuthMessage] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [syncSnapshot, setSyncSnapshot] = useState<CaptureSyncSnapshot>({
    accountUserId: null,
    isSyncing: false,
    pendingCount: 0,
    uploadingCount: 0,
    uploadedCount: 0,
    failedCount: 0,
    errors: [],
  });
  const [syncRevision, setSyncRevision] = useState(0);
  const savingRef = useRef(false);
  const homeCountsRequest = useRef(0);
  const sessionRef = useRef<AuthSession | null>(null);
  const authService = useMemo(() => new AuthService(api.auth, secureTokenStorage), []);
  const captureSyncService = useMemo(() => new CaptureSyncService({
    storage: {
      initialize: initializeCaptureStorage,
      getPendingCaptures,
      claimPendingCapture,
      markCaptureUploaded,
      returnCaptureToPending,
      markCaptureFailed,
      recoverInterruptedUploads,
      retryFailedCapture,
      retryFailedCaptures,
      getCaptureSyncSummary,
    },
    api: api.captures,
    network: Network,
    appState: AppState,
  }), []);
  const captureReportSubmissionService = useMemo(() => new CaptureReportSubmissionService({
    storage: {
      getCapture: getStoredCapture,
      markCaptureSubmitted,
      deletePhotoAfterSubmission: deleteCapturePhotoAfterSubmission,
    },
    api: api.captures,
    isSessionCurrent: (candidate) => (
      sessionRef.current?.user.id === candidate.user.id
      && sessionRef.current.token === candidate.token
    ),
  }), []);
  const accountUserId = session?.user.id ?? null;

  const applySession = useCallback((nextSession: AuthSession | null) => {
    sessionRef.current = nextSession;
    setSession(nextSession);
    captureSyncService.setSession(nextSession);
  }, [captureSyncService]);

  const refreshPendingCount = useCallback(async () => {
    try {
      setPendingCount(await getPendingCaptureCount(accountUserId));
    } catch {
      setNotice('Saved capture count is temporarily unavailable.');
    }
  }, [accountUserId]);

  const handleUnboundCaptureCountChanged = useCallback((count: number) => {
    setUnboundCaptureCount(count);
    if (count === 0) setScreen((current) => current === 'claim' ? 'home' : current);
  }, []);

  const restoreSession = useCallback(async () => {
    setAuthMessage('');
    setAuthStatus(sessionRef.current ? 'signed-in' : 'restoring');
    try {
      const restoredSession = await authService.restoreSession();
      applySession(restoredSession);
      setAuthStatus(restoredSession ? 'signed-in' : 'signed-out');
    } catch (error) {
      applySession(null);
      setAuthStatus('signed-out');
      setAuthMessage(error instanceof Error ? error.message : 'Could not restore your CivicPulse session.');
    }
  }, [applySession, authService]);

  const retryAuthentication = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (!currentSession) {
      await restoreSession();
      return;
    }

    setAuthMessage('');
    try {
      const validatedSession = await authService.refreshSession(currentSession.token);
      if (sessionRef.current?.token === currentSession.token) {
        applySession(validatedSession);
        setAuthStatus('signed-in');
      }
    } catch (error) {
      if (error instanceof AuthSessionError && error.code === 'session_invalid') {
        if (sessionRef.current?.token === currentSession.token) applySession(null);
        setAuthStatus('signed-out');
      }
      setAuthMessage(error instanceof Error ? error.message : 'Could not verify your saved session.');
    }
  }, [applySession, authService, restoreSession]);

  useEffect(() => {
    let active = true;
    void initializeCaptureStorage()
      .then(async () => {
        if (!active) return;
        setStorageReady(true);
        await refreshPendingCount();
      })
      .catch(() => {
        if (active) setNotice('Local capture storage could not be opened. Please try again.');
      });
    return () => { active = false; };
  }, [refreshPendingCount]);

  useEffect(() => {
    const unsubscribe = captureSyncService.subscribe((snapshot) => {
      setSyncSnapshot(snapshot);
      setSyncRevision((current) => current + 1);
    });
    const stop = captureSyncService.start({
      validateSession: (currentSession) => authService.refreshSession(currentSession.token),
      onSessionValidated: (validatedSession) => {
        applySession(validatedSession);
        setAuthStatus('signed-in');
        setAuthMessage('');
      },
      onSessionInvalid: (message) => {
        applySession(null);
        setAuthStatus('signed-out');
        setAuthMessage(message);
      },
      onSessionValidationError: (message) => {
        setAuthMessage(`Could not verify your saved session: ${message}`);
      },
    });
    return () => {
      stop();
      unsubscribe();
    };
  }, [applySession, authService, captureSyncService]);

  useEffect(() => {
    let active = true;
    void authService.restoreSession()
      .then((restoredSession) => {
        if (!active) return;
        applySession(restoredSession);
        setAuthStatus(restoredSession ? 'signed-in' : 'signed-out');
      })
      .catch((error: unknown) => {
        if (!active) return;
        applySession(null);
        setAuthStatus('signed-out');
        setAuthMessage(error instanceof Error ? error.message : 'Could not restore your CivicPulse session.');
      });
    return () => { active = false; };
  }, [applySession, authService]);

  useEffect(() => {
    if (screen === 'home' && storageReady) void refreshPendingCount();
  }, [screen, storageReady, refreshPendingCount]);

  useEffect(() => {
    if (accountUserId === null) {
      setUnboundCaptureCount(0);
      return undefined;
    }
    let active = true;
    setUnboundCaptureCount(0);
    void getUnboundCaptureCount()
      .then((count) => {
        if (active) setUnboundCaptureCount(count);
      })
      .catch(() => {
        if (active) setNotice('Offline captures could not be checked for claiming. Please try again.');
      });
    return () => { active = false; };
  }, [accountUserId]);

  useEffect(() => {
    const requestId = ++homeCountsRequest.current;
    if (!session || screen !== 'home') {
      if (!session) setHomeCounts(null);
      return undefined;
    }

    let active = true;
    const { user, token } = session;
    const isCurrent = () => (
      active
      && homeCountsRequest.current === requestId
      && sessionRef.current?.user.id === user.id
      && sessionRef.current.token === token
    );
    setHomeCounts({ accountUserId: user.id, draftsCount: null, reportsCount: null });

    void api.captures.listDrafts(token)
      .then((drafts) => {
        if (!isCurrent()) return;
        setHomeCounts((current) => current?.accountUserId === user.id
          ? { ...current, draftsCount: drafts.length }
          : current);
      })
      .catch((error: unknown) => {
        if (isCurrent()) {
          setNotice(`Could not load the My Drafts count: ${error instanceof Error ? error.message : 'Please try again.'}`);
        }
      });

    void api.reports.listMine(token)
      .then((reports) => {
        if (!isCurrent()) return;
        setHomeCounts((current) => current?.accountUserId === user.id
          ? { ...current, reportsCount: reports.length }
          : current);
      })
      .catch((error: unknown) => {
        if (isCurrent()) {
          setNotice(`Could not load the My Reports count: ${error instanceof Error ? error.message : 'Please try again.'}`);
        }
      });

    return () => {
      active = false;
      if (homeCountsRequest.current === requestId) homeCountsRequest.current += 1;
    };
  }, [screen, session]);

  async function signIn(email: string, password: string): Promise<AuthSession> {
    const authenticatedSession = await authService.signIn(email, password);
    applySession(authenticatedSession);
    setAuthStatus('signed-in');
    setAuthMessage('');
    setScreen('home');
    return authenticatedSession;
  }

  async function signOut(): Promise<void> {
    const previousSession = sessionRef.current;
    setSigningOut(true);
    applySession(null);
    try {
      await authService.signOut();
      applySession(null);
      setAuthStatus('signed-out');
      setAuthMessage('');
      setNotice('Signed out. Your saved captures remain on this device.');
      try {
        setPendingCount(await getPendingCaptureCount(null));
      } catch {
        setNotice('Signed out. Your captures remain saved; their count is temporarily unavailable.');
      }
    } catch (error) {
      applySession(previousSession);
      setAuthMessage(error instanceof Error
        ? `Could not securely sign out: ${error.message}`
        : 'Could not securely sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  async function retrySynchronization(): Promise<void> {
    if (!sessionRef.current) return;
    try {
      await captureSyncService.retryFailedCapture();
    } catch (error) {
      setNotice(error instanceof Error
        ? `Synchronization could not be retried: ${error.message}`
        : 'Synchronization could not be retried. Please try again.');
    }
  }

  async function retryGalleryCapture(captureId: string): Promise<void> {
    if (!sessionRef.current) throw new Error('Sign in again before retrying this upload.');
    const result = await captureSyncService.retryFailedCapture(captureId);
    if (!result) throw new Error('The capture could not be retried for the current resident account.');
  }

  async function submitGalleryCapture(
    captureId: string,
    fields: CaptureReportSubmissionFields,
  ) {
    const currentSession = sessionRef.current;
    if (!currentSession) {
      throw new Error('Sign in as the capture owner before submitting this report.');
    }
    try {
      return await captureReportSubmissionService.submitCapture(currentSession, captureId, fields);
    } catch (error) {
      if (isUnauthorized(error) && sessionRef.current?.token === currentSession.token) {
        await retryAuthentication();
      }
      throw error;
    }
  }

  const activeSyncSnapshot = syncSnapshot.accountUserId === accountUserId
    ? syncSnapshot
    : null;

  if (screen === 'claim' && accountUserId !== null && session) {
    return (
      <ClaimCapturesScreen
        accountUserId={accountUserId}
        accountEmail={session.user.email}
        onBack={() => setScreen('home')}
        onCapturesChanged={handleUnboundCaptureCountChanged}
      />
    );
  }
  if (screen === 'claim') {
    return <SignInScreen onBack={() => setScreen('home')} onSignIn={signIn} />;
  }

  async function confirmCapture(capture: CaptureMetadata): Promise<void> {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      await saveCapture(capture, accountUserId);
      await refreshPendingCount();
      setNotice(`Photo saved${capture.locationStatus === 'available' ? ' with location' : ''} on this device.`);
      setScreen('home');
    } catch {
      setSaveError('Could not save this photo on your device. Check available storage and tap Retry.');
      throw new Error('Capture save failed.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (screen === 'sign-in') {
    return <SignInScreen onBack={() => setScreen('home')} onSignIn={signIn} />;
  }

  if (screen === 'camera') {
    return (
      <CameraScreen
        visible
        saving={saving}
        saveError={saveError}
        onClose={() => setScreen('home')}
        onOpenGallery={() => setScreen('captures')}
        onConfirm={confirmCapture}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {screen === 'home' ? (
          <HomeScreen
            pendingCount={pendingCount}
            onCapture={() => { setSaveError(''); setScreen('camera'); }}
            notice={notice}
            onDismissNotice={() => setNotice('')}
            authStatus={authStatus}
            authUser={session?.user ?? null}
            authMessage={authMessage}
            signingOut={signingOut}
            onSignIn={() => setScreen('sign-in')}
            onSignOut={() => void signOut()}
            onRetryAuth={() => void retryAuthentication()}
            unboundCaptureCount={unboundCaptureCount}
            onClaimOfflineCaptures={() => setScreen('claim')}
            onOpenCaptures={() => setScreen('captures')}
            onOpenDrafts={() => setScreen('drafts')}
            onOpenReports={() => setScreen('reports')}
            draftsCount={homeCounts?.accountUserId === accountUserId ? homeCounts.draftsCount : null}
            reportsCount={homeCounts?.accountUserId === accountUserId ? homeCounts.reportsCount : null}
            syncPendingCount={activeSyncSnapshot?.pendingCount ?? 0}
            syncUploadingCount={activeSyncSnapshot?.uploadingCount ?? 0}
            syncUploadedCount={activeSyncSnapshot?.uploadedCount ?? 0}
            syncFailedCount={activeSyncSnapshot?.failedCount ?? 0}
            syncError={activeSyncSnapshot?.errors[0]?.message ?? null}
            syncing={activeSyncSnapshot?.isSyncing ?? false}
            onRetrySync={() => void retrySynchronization()}
          />
        ) : screen === 'captures' ? (
          <MyCapturesScreen
            key={accountUserId ?? 'signed-out'}
            accountUserId={accountUserId}
            syncRevision={syncRevision}
            onRetryCapture={retryGalleryCapture}
            onBack={() => setScreen('home')}
          />
        ) : screen === 'drafts' ? (
          <MyDraftsScreen
            key={accountUserId ?? 'signed-out'}
            accountUserId={accountUserId}
            token={session?.token ?? null}
            onLoadDrafts={(token) => api.captures.listDrafts(token)}
            onLoadPhoto={(token, captureId) => api.captures.downloadPhoto(token, captureId)}
            onLoadCategories={() => api.categories.list()}
            onSubmitCapture={submitGalleryCapture}
            onSignIn={() => setScreen('sign-in')}
          />
        ) : (
          <MyReportsScreen
            key={accountUserId ?? 'signed-out'}
            accountUserId={accountUserId}
            token={session?.token ?? null}
            onLoadReports={(token) => api.reports.listMine(token)}
            onSignIn={() => setScreen('sign-in')}
          />
        )}
      </View>
      <ResidentTabBar
        activeTab={screen === 'home' || screen === 'captures' || screen === 'drafts' || screen === 'reports'
          ? screen
          : 'home'}
        onSelect={(tab) => setScreen(tab)}
      />
    </View>
  );
}
