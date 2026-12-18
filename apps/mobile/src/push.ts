import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

let registered: string | null = null;

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });

export type PushState = 'on' | 'refused' | 'unavailable';

/** Asks once, then links this phone to the account. Needs the Expo project id that is added when the app is built for the stores. */
export async function enablePush(): Promise<PushState> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!Device.isDevice || !projectId) return 'unavailable';
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'LearnHub', importance: Notifications.AndroidImportance.HIGH });
  const now = await Notifications.getPermissionsAsync();
  if (!now.granted && !(await Notifications.requestPermissionsAsync()).granted) return 'refused';
  registered = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api('POST', '/notifications/devices', { token: registered, platform: Platform.OS });
  return 'on';
}

/** Called before signing out, so the next person does not receive this student's messages. */
export async function disablePush() {
  if (registered) await api('DELETE', `/notifications/devices/${encodeURIComponent(registered)}`).catch(() => {});
  registered = null;
}

/** Opens the message list when a notification is pressed. */
export function onPushOpened(open: () => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
