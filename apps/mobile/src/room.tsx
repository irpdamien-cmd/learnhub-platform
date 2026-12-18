import { useKeepAwake } from 'expo-keep-awake';
import { Camera } from 'expo-camera';
import { useEffect, useState } from 'react';
import WebView from 'react-native-webview';

/** The video room of the Jitsi-compatible server chosen in Settings. The app stays open, so attendance keeps counting. */
export function Room({ url, title }: { url: string; title: string }) {
  useKeepAwake();
  const [asked, setAsked] = useState(false);
  useEffect(() => { void Promise.all([Camera.requestCameraPermissionsAsync(), Camera.requestMicrophonePermissionsAsync()]).finally(() => setAsked(true)); }, []);
  const host = new URL(url).origin;
  return asked && (
    <WebView source={{ uri: url }} accessibilityLabel={title} style={{ flex: 1 }} originWhitelist={['https://*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith(host) || !r.isTopFrame}
      mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback mediaCapturePermissionGrantType="grantIfSameHostElsePrompt" />
  );
}
