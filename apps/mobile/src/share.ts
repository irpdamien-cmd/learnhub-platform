import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { raw } from './api';
import { shareFile } from './offline';

/** Fetches one of the student's own PDFs and hands it to the phone, to read, print or save. */
export async function openPdf(path: string, name: string) {
  const uri = shareFile(name, new Uint8Array(await (await raw('GET', path)).arrayBuffer()));
  if (Platform.OS === 'web') { globalThis.open(uri); return; }
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: name });
}
