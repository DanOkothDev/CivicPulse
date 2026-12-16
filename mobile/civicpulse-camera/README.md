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
