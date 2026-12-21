import * as SecureStore from 'expo-secure-store';
import type { SecureTokenStorage } from './authService';

const SESSION_TOKEN_KEY = 'civicpulse-camera-session-token';

export const secureTokenStorage: SecureTokenStorage = {
  get: () => SecureStore.getItemAsync(SESSION_TOKEN_KEY),
  set: (token) => SecureStore.setItemAsync(SESSION_TOKEN_KEY, token),
  remove: () => SecureStore.deleteItemAsync(SESSION_TOKEN_KEY),
};
