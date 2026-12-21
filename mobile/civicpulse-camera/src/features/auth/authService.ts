import type { ApiUser, LoginResponse } from '../../services/apiClient';

export type AuthSession = {
  token: string;
  user: ApiUser;
};

export interface AuthApi {
  login(email: string, password: string): Promise<LoginResponse>;
  getCurrentUser(token: string): Promise<ApiUser>;
}

export interface SecureTokenStorage {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  remove(): Promise<void>;
}

export class AuthSessionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthSessionError';
    this.code = code;
  }
}

function requireResident(user: ApiUser): ApiUser {
  if (!user || !Number.isSafeInteger(user.id) || user.id < 1) {
    throw new AuthSessionError('invalid_session', 'CivicPulse returned an invalid account.');
  }
  if (user.role !== 'resident') {
    throw new AuthSessionError(
      'resident_required',
      'CivicPulse Camera is available only to resident accounts.',
    );
  }
  if (!user.is_active) {
    throw new AuthSessionError('account_revoked', 'This CivicPulse account is inactive.');
  }
  if (user.must_change_password) {
    throw new AuthSessionError(
      'password_change_required',
      'Complete your password setup on the CivicPulse website before using Camera.',
    );
  }
  return user;
}

function isAuthenticationFailure(error: unknown): boolean {
  if (error instanceof AuthSessionError) return true;
  if (typeof error !== 'object' || error === null || !('status' in error)) return false;
  const status = error.status;
  return status === 401 || status === 403;
}

export class AuthService {
  private readonly api: AuthApi;
  private readonly tokenStorage: SecureTokenStorage;
  private operationGeneration = 0;
  private refreshGeneration = 0;
  private sessionGeneration = 0;
  private currentSession: AuthSession | null = null;
  private tokenStorageQueue: Promise<void> = Promise.resolve();

  constructor(
    api: AuthApi,
    tokenStorage: SecureTokenStorage,
  ) {
    this.api = api;
    this.tokenStorage = tokenStorage;
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    const generation = ++this.operationGeneration;
    const response = await this.api.login(email.trim().toLowerCase(), password);
    this.throwIfSuperseded(generation);
    if (!response || typeof response.token !== 'string' || response.token.length === 0) {
      throw new AuthSessionError('invalid_session', 'CivicPulse returned an invalid sign-in response.');
    }

    const loginUser = requireResident(response.user);
    const responseUser = await this.api.getCurrentUser(response.token);
    this.throwIfSuperseded(generation);
    const currentUser = requireResident(responseUser);
    if (loginUser.id !== currentUser.id) {
      throw new AuthSessionError('invalid_session', 'The CivicPulse account changed during sign-in.');
    }

    const persisted = await this.runTokenStorage(async () => {
      if (!this.isCurrentOperation(generation)) return false;
      await this.tokenStorage.set(response.token);
      return true;
    });
    if (!persisted || !this.isCurrentOperation(generation)) this.throwIfSuperseded(generation);

    const session = { token: response.token, user: currentUser };
    this.recordSession(session, generation);
    return session;
  }

  async restoreSession(): Promise<AuthSession | null> {
    const generation = ++this.operationGeneration;
    const token = await this.runTokenStorage(async () => {
      if (!this.isCurrentOperation(generation)) return null;
      return this.tokenStorage.get();
    });
    if (!this.isCurrentOperation(generation)) return this.getCurrentSessionForLatestOperation();
    if (!token) {
      this.recordSession(null, generation);
      return null;
    }

    const session = await this.validateStoredSession(token, generation);
    return session ?? this.getCurrentSessionForLatestOperation();
  }

  async refreshSession(token: string): Promise<AuthSession> {
    const generation = this.operationGeneration;
    if (!this.isCurrentSession(token, generation)) throw this.supersededOperationError();

    const refreshGeneration = ++this.refreshGeneration;
    const session = await this.validateStoredSession(token, generation, true, refreshGeneration);
    if (!session) {
      throw this.supersededOperationError();
    }
    return session;
  }

  async signOut(): Promise<void> {
    const generation = ++this.operationGeneration;
    const previousSession = this.currentSession;
    this.recordSession(null, generation);
    try {
      await this.runTokenStorage(async () => {
        if (this.isCurrentOperation(generation)) await this.tokenStorage.remove();
      });
    } catch (error) {
      if (this.isCurrentOperation(generation)) this.recordSession(previousSession, generation);
      throw error;
    }
  }

  private async validateStoredSession(
    token: string,
    generation: number,
    requireCurrentSession = false,
    refreshGeneration?: number,
  ): Promise<AuthSession | null> {
    const ownsValidation = () => (
      this.isCurrentOperation(generation)
      && (!requireCurrentSession || this.isCurrentSession(token, generation))
      && (refreshGeneration === undefined || this.refreshGeneration === refreshGeneration)
    );
    try {
      const responseUser = await this.api.getCurrentUser(token);
      if (!ownsValidation()) return null;
      const user = requireResident(responseUser);
      const session = { token, user };
      this.recordSession(session, generation);
      return session;
    } catch (error) {
      if (!ownsValidation()) return null;
      if (!isAuthenticationFailure(error)) throw error;

      const removed = await this.removeStoredTokenIfCurrent(
        token,
        generation,
        requireCurrentSession,
        refreshGeneration,
      );
      if (!ownsValidation()) return null;
      if (removed) this.recordSession(null, generation);
      throw new AuthSessionError(
        'session_invalid',
        'Your CivicPulse session expired or is no longer valid. Please sign in again.',
      );
    }
  }

  private async removeStoredTokenIfCurrent(
    token: string,
    generation: number,
    requireCurrentSession = false,
    refreshGeneration?: number,
  ): Promise<boolean> {
    const ownsValidation = () => (
      this.isCurrentOperation(generation)
      && (!requireCurrentSession || this.isCurrentSession(token, generation))
      && (refreshGeneration === undefined || this.refreshGeneration === refreshGeneration)
    );
    return this.runTokenStorage(async () => {
      if (!ownsValidation()) return false;
      const storedToken = await this.tokenStorage.get();
      if (!ownsValidation() || storedToken !== token) return false;
      await this.tokenStorage.remove();
      return true;
    });
  }

  private runTokenStorage<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tokenStorageQueue.then(operation);
    this.tokenStorageQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private isCurrentOperation(generation: number): boolean {
    return this.operationGeneration === generation;
  }

  private throwIfSuperseded(generation: number): void {
    if (this.isCurrentOperation(generation)) return;
    throw this.supersededOperationError();
  }

  private supersededOperationError(): AuthSessionError {
    return new AuthSessionError(
      'operation_superseded',
      'This authentication operation was superseded by a newer request.',
    );
  }

  private isCurrentSession(token: string, generation: number): boolean {
    return this.isCurrentOperation(generation)
      && this.currentSession?.token === token;
  }

  private recordSession(session: AuthSession | null, generation: number): void {
    this.currentSession = session;
    this.sessionGeneration = generation;
  }

  private getCurrentSessionForLatestOperation(): AuthSession | null {
    return this.sessionGeneration === this.operationGeneration ? this.currentSession : null;
  }
}
