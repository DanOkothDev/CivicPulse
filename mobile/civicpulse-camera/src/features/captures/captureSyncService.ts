import type { AppStateStatus } from 'react-native';
import type { CaptureUploadInput, CaptureUploadResponse } from '../../services/apiClient';
import type { AuthSession } from '../auth/authService';
import type { CaptureSyncSummary, StoredCapture } from './captureStorage';

const RECOVERY_STALE_AFTER_MS = 5 * 60 * 1000;
const MAX_STORED_ERROR_LENGTH = 500;

class CaptureUploadResponseError extends Error {
  readonly status = 200;
  readonly code = 'capture_id_mismatch';

  constructor() {
    super('CivicPulse returned a different capture ID than the one uploaded.');
    this.name = 'CaptureUploadResponseError';
  }
}

export type CaptureSyncIssue = {
  captureId: string | null;
  message: string;
  retryable: boolean;
};

export type CaptureSyncSnapshot = CaptureSyncSummary & {
  accountUserId: number | null;
  isSyncing: boolean;
  errors: CaptureSyncIssue[];
};

export type CaptureSyncRunResult = {
  uploadedCount: number;
  remainingCount: number;
  failedCount: number;
  errors: CaptureSyncIssue[];
};

type SessionValidationResult =
  | { status: 'validated'; session: AuthSession }
  | { status: 'invalid' | 'unavailable' | 'stale' };

export interface CaptureSyncStorage {
  initialize(): Promise<void>;
  getPendingCaptures(accountUserId: number): Promise<StoredCapture[]>;
  claimPendingCapture(
    captureId: string,
    accountUserId: number,
    uploadStartedAt: string,
  ): Promise<StoredCapture | null>;
  markCaptureUploaded(
    captureId: string,
    accountUserId: number,
    draftId: number,
    draftExpiresAt: string,
  ): Promise<boolean>;
  returnCaptureToPending(captureId: string, accountUserId: number, error: string): Promise<boolean>;
  markCaptureFailed(captureId: string, accountUserId: number, error: string): Promise<boolean>;
  recoverInterruptedUploads(accountUserId: number, staleBefore: string): Promise<number>;
  retryFailedCapture(captureId: string, accountUserId: number): Promise<boolean>;
  retryFailedCaptures(accountUserId: number): Promise<number>;
  getCaptureSyncSummary(accountUserId: number): Promise<CaptureSyncSummary>;
}

export interface CaptureUploadApi {
  uploadCapture(token: string, capture: CaptureUploadInput): Promise<CaptureUploadResponse>;
}

type NetworkState = {
  isConnected?: boolean;
  isInternetReachable?: boolean;
};

export interface CaptureSyncNetwork {
  getNetworkStateAsync(): Promise<NetworkState>;
  addNetworkStateListener(listener: (state: NetworkState) => void): { remove(): void };
}

export interface CaptureSyncAppState {
  addEventListener(
    event: 'change',
    listener: (state: AppStateStatus) => void,
  ): { remove(): void };
}

export type CaptureSyncLifecycle = {
  validateSession(session: AuthSession): Promise<AuthSession>;
  onSessionValidated(session: AuthSession): void;
  onSessionInvalid(message: string): void;
  onSessionValidationError(message: string): void;
};

export type CaptureSyncDependencies = {
  storage: CaptureSyncStorage;
  api: CaptureUploadApi;
  network: CaptureSyncNetwork;
  appState: CaptureSyncAppState;
  now?: () => Date;
};

const emptySummary: CaptureSyncSummary = {
  pendingCount: 0,
  uploadingCount: 0,
  uploadedCount: 0,
  failedCount: 0,
};

function isResidentSession(session: AuthSession | null): session is AuthSession {
  return session !== null
    && Number.isSafeInteger(session.user.id)
    && session.user.id > 0
    && session.user.role === 'resident'
    && session.user.is_active
    && !session.user.must_change_password
    && typeof session.token === 'string'
    && session.token.length > 0;
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'CivicPulse could not synchronize this capture.';
  return message.slice(0, MAX_STORED_ERROR_LENGTH);
}

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return typeof error.code === 'string' ? error.code : null;
}

function errorStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  return typeof error.status === 'number' ? error.status : null;
}

function isSessionInvalid(error: unknown): boolean {
  return errorCode(error) === 'session_invalid';
}

function isAuthenticationError(error: unknown): boolean {
  const status = errorStatus(error);
  return status === 401 || status === 403;
}

function isPermanentClientError(error: unknown): boolean {
  const status = errorStatus(error);
  return status !== null && status >= 400 && status < 500 && !isAuthenticationError(error)
    && status !== 408 && status !== 425 && status !== 429;
}

export class CaptureSyncService {
  private readonly dependencies: CaptureSyncDependencies;
  private readonly listeners = new Set<(snapshot: CaptureSyncSnapshot) => void>();
  private readonly transientFailures = new Map<number, number>();
  private readonly retryAfter = new Map<number, number>();
  private snapshot: CaptureSyncSnapshot = {
    accountUserId: null,
    isSyncing: false,
    ...emptySummary,
    errors: [],
  };
  private currentSession: AuthSession | null = null;
  private lifecycle: CaptureSyncLifecycle | null = null;
  private activeRun: {
    accountUserId: number;
    token: string;
    promise: Promise<CaptureSyncRunResult | null>;
  } | null = null;
  private readonly sessionValidations = new Map<
    number,
    Map<string, Promise<SessionValidationResult>>
  >();
  private networkSubscription: { remove(): void } | null = null;
  private appStateSubscription: { remove(): void } | null = null;
  private started = false;

  constructor(dependencies: CaptureSyncDependencies) {
    this.dependencies = dependencies;
  }

  getSnapshot(): CaptureSyncSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: CaptureSyncSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  start(lifecycle: CaptureSyncLifecycle): () => void {
    if (this.started) return () => this.stop();
    this.started = true;
    this.lifecycle = lifecycle;
    this.networkSubscription = this.dependencies.network.addNetworkStateListener((state) => {
      if (state.isConnected === false || state.isInternetReachable === false) return;
      void this.synchronize(false);
    });
    this.appStateSubscription = this.dependencies.appState.addEventListener('change', (state) => {
      if (state === 'active') void this.revalidateAndSynchronize();
    });
    if (this.currentSession) void this.synchronize(false);
    return () => this.stop();
  }

  stop(): void {
    this.networkSubscription?.remove();
    this.appStateSubscription?.remove();
    this.networkSubscription = null;
    this.appStateSubscription = null;
    this.started = false;
    this.lifecycle = null;
    this.setSession(null);
  }

  setSession(session: AuthSession | null): void {
    const previousAccountId = this.currentSession?.user.id ?? null;
    this.currentSession = isResidentSession(session) ? session : null;
    if (!this.currentSession) {
      this.publish({
        accountUserId: null,
        isSyncing: false,
        ...emptySummary,
        errors: [],
      });
      return;
    }

    if (previousAccountId !== this.currentSession.user.id) {
      this.publish({
        accountUserId: this.currentSession.user.id,
        isSyncing: false,
        ...emptySummary,
        errors: [],
      });
    }
    if (this.started) void this.synchronize(false);
  }

  async retryFailedCapture(captureId?: string): Promise<CaptureSyncRunResult | null> {
    const session = this.currentSession;
    if (!this.started || !isResidentSession(session)) return null;
    if (this.activeRun) await this.activeRun.promise;
    if (!this.isCurrentSession(session)) return null;

    await this.dependencies.storage.initialize();
    if (captureId === undefined) {
      await this.dependencies.storage.retryFailedCaptures(session.user.id);
    } else {
      await this.dependencies.storage.retryFailedCapture(captureId, session.user.id);
    }
    this.retryAfter.delete(session.user.id);
    this.transientFailures.delete(session.user.id);
    this.replaceSnapshot(session.user.id, { errors: [] });
    return this.runForSession(session, true);
  }

  async synchronizeNow(): Promise<CaptureSyncRunResult | null> {
    const session = this.currentSession;
    if (!this.started || !isResidentSession(session)) return null;
    return this.runForSession(session, true);
  }

  private isCurrentSession(session: AuthSession): boolean {
    return this.started
      && this.currentSession?.user.id === session.user.id
      && this.currentSession.token === session.token;
  }

  private revalidateAndSynchronize(): Promise<void> {
    const session = this.currentSession;
    const lifecycle = this.lifecycle;
    if (!session || !lifecycle || !this.started) return Promise.resolve();

    return this.validateSession(session, lifecycle).then(async (result) => {
      if (result.status === 'validated' && this.isCurrentSession(result.session)) {
        await this.runForSession(result.session, false);
      }
    });
  }

  private validateSession(
    session: AuthSession,
    lifecycle: CaptureSyncLifecycle,
  ): Promise<SessionValidationResult> {
    let accountValidations = this.sessionValidations.get(session.user.id);
    const activeValidation = accountValidations?.get(session.token);
    if (activeValidation) return activeValidation;

    const promise = Promise.resolve()
      .then(() => this.performSessionValidation(session, lifecycle));
    if (!accountValidations) {
      accountValidations = new Map();
      this.sessionValidations.set(session.user.id, accountValidations);
    }
    accountValidations.set(session.token, promise);
    const clearValidation = () => {
      if (accountValidations?.get(session.token) === promise) {
        accountValidations.delete(session.token);
        if (accountValidations.size === 0) this.sessionValidations.delete(session.user.id);
      }
    };
    void promise.then(clearValidation, clearValidation);
    return promise;
  }

  private async performSessionValidation(
    session: AuthSession,
    lifecycle: CaptureSyncLifecycle,
  ): Promise<SessionValidationResult> {
    if (!this.isCurrentSession(session)) return { status: 'stale' };
    let validatedSession: AuthSession;
    try {
      validatedSession = await lifecycle.validateSession(session);
    } catch (error) {
      if (!this.isCurrentSession(session)) return { status: 'stale' };
      if (isSessionInvalid(error)) {
        this.setSession(null);
        lifecycle.onSessionInvalid(errorMessage(error));
        return { status: 'invalid' };
      } else {
        lifecycle.onSessionValidationError(errorMessage(error));
        return { status: 'unavailable' };
      }
    }
    if (!this.isCurrentSession(session)) return { status: 'stale' };
    if (!isResidentSession(validatedSession) || validatedSession.user.id !== session.user.id) {
      this.setSession(null);
      lifecycle.onSessionInvalid('Your resident session is no longer valid. Please sign in again.');
      return { status: 'invalid' };
    }

    this.currentSession = validatedSession;
    lifecycle.onSessionValidated(validatedSession);
    return { status: 'validated', session: validatedSession };
  }

  private synchronize(force: boolean): Promise<CaptureSyncRunResult | null> {
    const session = this.currentSession;
    if (!this.started || !isResidentSession(session)) return Promise.resolve(null);
    return this.runForSession(session, force);
  }

  private runForSession(
    session: AuthSession,
    force: boolean,
  ): Promise<CaptureSyncRunResult | null> {
    if (!this.isCurrentSession(session)) return Promise.resolve(null);
    const running = this.activeRun;
    if (running) {
      if (running.accountUserId === session.user.id && running.token === session.token) {
        return running.promise;
      }
      return running.promise.then(() => this.runForSession(session, force));
    }

    const retryTime = this.retryAfter.get(session.user.id) ?? 0;
    const now = this.dependencies.now?.().getTime() ?? Date.now();
    if (!force && retryTime > now) return Promise.resolve(this.resultFromSnapshot(session.user.id));

    const promise = this.execute(session);
    this.activeRun = { accountUserId: session.user.id, token: session.token, promise };
    const clearRun = () => {
      if (this.activeRun?.promise === promise) this.activeRun = null;
    };
    void promise.then(clearRun, clearRun);
    return promise;
  }

  private async execute(session: AuthSession): Promise<CaptureSyncRunResult | null> {
    const accountUserId = session.user.id;
    const errors: CaptureSyncIssue[] = [];
    let uploadedCount = 0;
    this.replaceSnapshot(accountUserId, { isSyncing: true, errors: [] });

    try {
      await this.dependencies.storage.initialize();
      if (!this.isCurrentSession(session)) return null;

      const now = this.dependencies.now?.() ?? new Date();
      const staleBefore = new Date(now.getTime() - RECOVERY_STALE_AFTER_MS).toISOString();
      await this.dependencies.storage.recoverInterruptedUploads(accountUserId, staleBefore);

      const initialSummary = await this.dependencies.storage.getCaptureSyncSummary(accountUserId);
      this.replaceSnapshot(accountUserId, { ...initialSummary, isSyncing: true });

      const networkState = await this.dependencies.network.getNetworkStateAsync();
      if (networkState.isConnected === false || networkState.isInternetReachable === false) {
        const issue = {
          captureId: null,
          message: 'No internet connection is available. Captures remain saved and can be retried.',
          retryable: true,
        };
        errors.push(issue);
        this.replaceSnapshot(accountUserId, { isSyncing: false, errors });
        return this.createResult(accountUserId, uploadedCount, errors);
      }
      if (!this.isCurrentSession(session)) return null;

      const pendingCaptures = await this.dependencies.storage.getPendingCaptures(accountUserId);
      for (const capture of pendingCaptures) {
        if (!this.isCurrentSession(session)) break;
        const claimedCapture = await this.dependencies.storage.claimPendingCapture(
          capture.captureId,
          accountUserId,
          (this.dependencies.now?.() ?? new Date()).toISOString(),
        );
        if (!claimedCapture) continue;

        this.adjustSnapshot(accountUserId, (current) => ({
          pendingCount: Math.max(0, current.pendingCount - 1),
          uploadingCount: current.uploadingCount + 1,
        }));

        if (!this.isCurrentSession(session)) {
          await this.dependencies.storage.returnCaptureToPending(
            capture.captureId,
            accountUserId,
            'Upload was paused because the signed-in account changed.',
          );
          this.adjustSnapshot(accountUserId, (current) => ({
            pendingCount: current.pendingCount + 1,
            uploadingCount: Math.max(0, current.uploadingCount - 1),
          }));
          break;
        }

        let response: CaptureUploadResponse;
        try {
          response = await this.dependencies.api.uploadCapture(session.token, {
            captureId: claimedCapture.captureId,
            capturedAt: claimedCapture.capturedAt,
            latitude: claimedCapture.latitude,
            longitude: claimedCapture.longitude,
            accuracy: claimedCapture.accuracy,
            photoUri: claimedCapture.photoUri,
          });
          if (response.capture_id !== capture.captureId) {
            throw new CaptureUploadResponseError();
          }
        } catch (error) {
          const message = errorMessage(error);
          if (isAuthenticationError(error)) {
            await this.dependencies.storage.returnCaptureToPending(
              capture.captureId,
              accountUserId,
              message,
            );
            this.adjustSnapshot(accountUserId, (current) => ({
              pendingCount: current.pendingCount + 1,
              uploadingCount: Math.max(0, current.uploadingCount - 1),
            }));
            errors.push({ captureId: capture.captureId, message, retryable: true });
            await this.handleUploadAuthenticationError(session, error);
            break;
          }

          if (isPermanentClientError(error)) {
            await this.dependencies.storage.markCaptureFailed(
              capture.captureId,
              accountUserId,
              message,
            );
            this.adjustSnapshot(accountUserId, (current) => ({
              uploadingCount: Math.max(0, current.uploadingCount - 1),
              failedCount: current.failedCount + 1,
            }));
            errors.push({ captureId: capture.captureId, message, retryable: false });
            continue;
          }

          await this.dependencies.storage.returnCaptureToPending(
            capture.captureId,
            accountUserId,
            message,
          );
          this.adjustSnapshot(accountUserId, (current) => ({
            pendingCount: current.pendingCount + 1,
            uploadingCount: Math.max(0, current.uploadingCount - 1),
          }));
          errors.push({ captureId: capture.captureId, message, retryable: true });
          this.registerTransientFailure(accountUserId);
          break;
        }

        const markedUploaded = await this.dependencies.storage.markCaptureUploaded(
          capture.captureId,
          accountUserId,
          response.draft_id,
          response.draft_expires_at,
        );
        if (!markedUploaded) {
          const message = 'CivicPulse confirmed this capture, but its local upload state could not be updated.';
          errors.push({ captureId: capture.captureId, message, retryable: true });
          this.registerTransientFailure(accountUserId);
          break;
        }
        uploadedCount += 1;
        this.adjustSnapshot(accountUserId, (current) => ({
          uploadingCount: Math.max(0, current.uploadingCount - 1),
          uploadedCount: current.uploadedCount + 1,
        }));
      }

      if (uploadedCount > 0) {
        this.transientFailures.delete(accountUserId);
        this.retryAfter.delete(accountUserId);
      }

      const finalSummary = await this.dependencies.storage.getCaptureSyncSummary(accountUserId);
      this.replaceSnapshot(accountUserId, { ...finalSummary, isSyncing: false, errors });
      return this.createResult(accountUserId, uploadedCount, errors);
    } catch (error) {
      const issue = { captureId: null, message: errorMessage(error), retryable: true };
      errors.push(issue);
      this.replaceSnapshot(accountUserId, { isSyncing: false, errors });
      return this.createResult(accountUserId, uploadedCount, errors);
    }
  }

  private async handleUploadAuthenticationError(
    session: AuthSession,
    error: unknown,
  ): Promise<void> {
    const lifecycle = this.lifecycle;
    if (!lifecycle || !this.isCurrentSession(session)) return;
    const result = await this.validateSession(session, lifecycle);
    if (result.status === 'validated' && this.isCurrentSession(result.session)) {
      lifecycle.onSessionValidationError(errorMessage(error));
    }
  }

  private registerTransientFailure(accountUserId: number): void {
    const attempts = (this.transientFailures.get(accountUserId) ?? 0) + 1;
    this.transientFailures.set(accountUserId, attempts);
    const delayMs = Math.min(60_000, 2 ** Math.min(attempts, 6) * 1000);
    const now = this.dependencies.now?.().getTime() ?? Date.now();
    this.retryAfter.set(accountUserId, now + delayMs);
  }

  private async createResult(
    accountUserId: number,
    uploadedCount: number,
    errors: CaptureSyncIssue[],
  ): Promise<CaptureSyncRunResult> {
    let summary: CaptureSyncSummary;
    try {
      summary = await this.dependencies.storage.getCaptureSyncSummary(accountUserId);
    } catch {
      summary = this.snapshot.accountUserId === accountUserId ? this.snapshot : emptySummary;
    }
    return {
      uploadedCount,
      remainingCount: summary.pendingCount + summary.uploadingCount + summary.failedCount,
      failedCount: summary.failedCount,
      errors: [...errors],
    };
  }

  private resultFromSnapshot(accountUserId: number): CaptureSyncRunResult {
    const summary = this.snapshot.accountUserId === accountUserId
      ? this.snapshot
      : emptySummary;
    return {
      uploadedCount: 0,
      remainingCount: summary.pendingCount + summary.uploadingCount + summary.failedCount,
      failedCount: summary.failedCount,
      errors: [...this.snapshot.errors],
    };
  }

  private replaceSnapshot(
    accountUserId: number,
    changes: Partial<Omit<CaptureSyncSnapshot, 'accountUserId'>>,
  ): void {
    if (this.currentSession?.user.id !== accountUserId) return;
    this.publish({ ...this.snapshot, ...changes, accountUserId });
  }

  private adjustSnapshot(
    accountUserId: number,
    update: (current: CaptureSyncSnapshot) => Partial<CaptureSyncSnapshot>,
  ): void {
    if (this.currentSession?.user.id !== accountUserId) return;
    this.publish({ ...this.snapshot, ...update(this.snapshot), accountUserId });
  }

  private publish(snapshot: CaptureSyncSnapshot): void {
    this.snapshot = { ...snapshot, errors: [...snapshot.errors] };
    for (const listener of this.listeners) listener(this.snapshot);
  }
}
