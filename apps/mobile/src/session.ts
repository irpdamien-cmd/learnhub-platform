import * as SecureStore from 'expo-secure-store';

// The session key is kept in the Android Keystore or the iOS Keychain, and never leaves this phone in a backup.
const KEY = 'learnhub.session';
export const readToken = () => SecureStore.getItemAsync(KEY);
export const saveToken = (t: string) => SecureStore.setItemAsync(KEY, t, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
export const clearToken = () => SecureStore.deleteItemAsync(KEY);
