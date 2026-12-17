import { useCallback, useEffect, useRef, useState } from 'react';
import CameraScreen from './src/features/camera/CameraScreen';
import type { CaptureMetadata } from './src/features/camera/types';
import HomeScreen from './src/features/home/HomeScreen';
import { getPendingCaptureCount, initializeCaptureStorage, saveCapture } from './src/features/captures/captureStorage';

export default function App() {
  const [screen, setScreen] = useState<'home' | 'camera'>('home');
  const [notice, setNotice] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [storageReady, setStorageReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const savingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    try {
      setPendingCount(await getPendingCaptureCount());
    } catch {
      setNotice('Saved capture count is temporarily unavailable.');
    }
  }, []);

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
    if (screen === 'home' && storageReady) void refreshPendingCount();
  }, [screen, storageReady, refreshPendingCount]);

  async function confirmCapture(capture: CaptureMetadata): Promise<void> {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      await saveCapture(capture);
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

  if (screen === 'camera') {
    return (
      <CameraScreen
        saving={saving}
        saveError={saveError}
        onClose={() => setScreen('home')}
        onConfirm={confirmCapture}
      />
    );
  }

  return <HomeScreen pendingCount={pendingCount} onCapture={() => { setSaveError(''); setScreen('camera'); }} notice={notice} onDismissNotice={() => {
    setNotice('');
  }} />;
}
