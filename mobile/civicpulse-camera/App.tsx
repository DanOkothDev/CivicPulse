import { useState } from 'react';
import CameraScreen from './src/features/camera/CameraScreen';
import HomeScreen from './src/features/home/HomeScreen';

export default function App() {
  const [screen, setScreen] = useState<'home' | 'camera'>('home');
  const [notice, setNotice] = useState('');

  if (screen === 'camera') {
    return (
      <CameraScreen
        onClose={() => setScreen('home')}
        onConfirm={() => {
          setScreen('home');
          setNotice('Photo confirmed for this session. Local saving is not available yet.');
        }}
      />
    );
  }

  return <HomeScreen onCapture={() => setScreen('camera')} notice={notice} onDismissNotice={() => setNotice('')} />;
}
