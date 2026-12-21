# CivicPulse Camera

Standalone React Native application built with Expo and TypeScript.

## Requirements

- Node.js LTS
- npm
- Expo Go on a supported Android device, or an Android emulator configured with Android Studio

## Installation

From this directory:

```sh
npm install
```

## Development

Start the Expo development server:

```sh
npm start
```

Scan the QR code with Expo Go on Android, or press `a` to open an available Android emulator. You can also run `npm run android` to start Expo and open the emulator directly.

Check TypeScript:

```sh
npm run typecheck
```

Run authentication, capture, and synchronization tests:

```sh
npm test
```

## Sign-in and offline captures

Set `EXPO_PUBLIC_API_BASE_URL` to the CivicPulse backend origin or to an origin already ending in `/api/v1`. The mobile API client uses this value and targets the existing `/api/v1/auth/login` and `/api/v1/auth/me` endpoints. A network connection is required to sign in or restore a session; camera capture remains available offline.

The app stores only its JWT in Expo SecureStore. It revalidates restored sessions against the backend; expired, revoked, or non-resident sessions must sign in again. There is no refresh-token endpoint.

Local captures are never removed during sign-in or sign-out. While signed out, only unbound captures appear in the gallery; a signed-in resident sees only captures bound to that resident. Captures created before sign-in remain unbound and hidden from authenticated galleries until the resident explicitly reviews and claims all or selected captures. Claiming requires confirmation and permanently associates those captures with the account on this device without uploading, deleting, or replacing their photos. New captures are associated locally with the resident ID returned and revalidated by the backend. The local association only scopes this device's gallery and is not proof of server-side ownership.

Bound resident captures synchronize to `POST /api/v1/captures` when the app is online. Uploads use the original capture UUID and are idempotent; retryable failures remain pending, while permanent validation failures require an explicit retry. Interrupted uploads are recovered after restart. Successful uploads retain their local metadata and photo for later resident review; uploading never creates or publishes a report.

## Project structure

```text
App.tsx              Application entry screen
src/components/      Shared UI components
src/features/        Feature-specific screens and logic
src/hooks/           Shared React hooks
src/services/        API and platform services
src/theme/           Shared design tokens and styles
```

Dependencies and configuration are isolated to this directory.
