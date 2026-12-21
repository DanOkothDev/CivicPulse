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

  constructor(
    api: AuthApi,
    tokenStorage: SecureTokenStorage,
  ) {
    this.api = api;
    this.tokenStorage = tokenStorage;
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    const response = await this.api.login(email.trim().toLowerCase(), password);
    if (!response || typeof response.token !== 'string' || response.token.length === 0) {
      throw new AuthSessionError('invalid_session', 'CivicPulse returned an invalid sign-in response.');
    }

    const loginUser = requireResident(response.user);
    const currentUser = requireResident(await this.api.getCurrentUser(response.token));
    if (loginUser.id !== currentUser.id) {
      throw new AuthSessionError('invalid_session', 'The CivicPulse account changed during sign-in.');
    }

    await this.tokenStorage.set(response.token);
    return { token: response.token, user: currentUser };
  }

  async restoreSession(): Promise<AuthSession | null> {
    const token = await this.tokenStorage.get();
    if (!token) return null;
    return this.validateStoredSession(token);
  }

  async refreshSession(token: string): Promise<AuthSession> {
    return this.validateStoredSession(token);
  }

  async signOut(): Promise<void> {
    await this.tokenStorage.remove();
  }

  private async validateStoredSession(token: string): Promise<AuthSession> {
    try {
      const user = requireResident(await this.api.getCurrentUser(token));
      return { token, user };
    } catch (error) {
      if (!isAuthenticationFailure(error)) throw error;

      await this.tokenStorage.remove();
      throw new AuthSessionError(
        'session_invalid',
        'Your CivicPulse session expired or is no longer valid. Please sign in again.',
      );
    }
  }
}
