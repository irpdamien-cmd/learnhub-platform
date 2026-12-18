import { Asset } from 'expo-asset';
import { useEffect, useRef, useState } from 'react';
import WebView from 'react-native-webview';
import { Note } from './ui';

/**
 * Draws a PDF inside the app. Android has no PDF reader that apps can embed, so a small page that
 * ships with the app (assets/viewer.html, built from pdf.js) draws it. It works without a connection.
 */
export function PdfView({ base64, title }: { base64: string; title: string }) {
  const web = useRef<WebView<object>>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { Asset.fromModule(require('../assets/viewer.html')).downloadAsync().then((a) => setUri(a.localUri), () => setFailed(true)); }, []);
  if (failed) return <Note kind="bad">This file could not be shown. Try it on the LearnHub website.</Note>;
  return uri && (
    <WebView ref={web} source={{ uri }} accessibilityLabel={title} style={{ flex: 1 }} originWhitelist={['file://*']} allowFileAccess allowingReadAccessToURL={uri} incognito
      onShouldStartLoadWithRequest={(r) => r.url.startsWith('file://')} onMessage={(e) => { if (e.nativeEvent.data === 'failed') setFailed(true); }}
      onLoadEnd={() => web.current?.injectJavaScript(`show(${JSON.stringify(base64)}); true;`)} />
  );
}
