import { useState } from 'react';
import CameraScreen from './src/features/camera/CameraScreen';
import type { CaptureMetadata } from './src/features/camera/types';
import HomeScreen from './src/features/home/HomeScreen';

export default function App() {
  const [screen, setScreen] = useState<'home' | 'camera'>('home');
  const [notice, setNotice] = useState('');
  const [confirmedCapture, setConfirmedCapture] = useState<CaptureMetadata | null>(null);

  if (screen === 'camera') {
    return (
      <CameraScreen
        onClose={() => setScreen('home')}
        onConfirm={(capture) => {
          setConfirmedCapture(capture);
          setScreen('home');
          setNotice(`Photo confirmed${capture.locationStatus === 'available' ? ' with location' : ''}. It is available for this session only.`);
        }}
      />
    );
  }

  return <HomeScreen onCapture={() => setScreen('camera')} notice={notice} onDismissNotice={() => {
    setNotice('');
    setConfirmedCapture(null);
  }} />;
}
