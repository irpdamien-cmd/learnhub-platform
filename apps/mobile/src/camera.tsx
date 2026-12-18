import { Camera, CameraView } from 'expo-camera';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Note, T } from './ui';

export const askForCamera = async () => (await Camera.requestCameraPermissionsAsync()).granted;

/** Shows the student their own picture. The picture is never recorded or sent; only a stopped camera is reported. */
export function ExamCamera({ signal }: { signal: (kind: string) => Promise<void> }) {
  const [off, setOff] = useState(false);
  if (off) return <Note kind="wait"><T>Your camera is not working. This does not count against you.</T><Button quiet label="Try the camera again" onPress={() => setOff(false)} /></Note>;
  return <View style={{ alignSelf: 'flex-end', borderRadius: 8, overflow: 'hidden' }}><CameraView facing="front" mute style={{ width: 110, height: 145 }} accessibilityLabel="Your camera, seen only by you" onMountError={() => { setOff(true); void signal('CAMERA_DISCONNECTED'); }} /></View>;
}
