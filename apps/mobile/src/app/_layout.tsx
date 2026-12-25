import { Tinos_400Regular, Tinos_700Bold } from '@expo-google-fonts/tinos';
import { useFonts } from 'expo-font';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { api, restore, whenSignedOut } from '../api';
import { MeContext } from '../me';
import { onPushOpened } from '../push';
import { FONT } from '../ui';

void SplashScreen.preventAutoHideAsync();

export default function Root() {
  const [fonts, fontError] = useFonts({ Tinos_400Regular, Tinos_700Bold });
  const [me, setMe] = useState<any>(undefined);
  const [offline, setOffline] = useState(false);
  const router = useRouter();

  const reload = useCallback(async () => {
    try { setMe(await api('GET', '/auth/me')); setOffline(false); } catch (e: any) {
      if (e.status === 401) setMe(null);
      else { setOffline(true); setMe((old: any) => old ?? { offline: true, role: 'STUDENT', mfaEnabled: false }); }
    }
  }, []);
  useEffect(() => {
    whenSignedOut(() => setMe(null));
    void restore().then((has) => (has ? reload() : setMe(null)));
  }, [reload]);
  const ready = (fonts || fontError) && me !== undefined;
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  useEffect(() => onPushOpened(() => router.push('/messages')), [router]);
  if (!ready) return null;

  const inside = !!me && !me.mfaNeeded && (!me.mfaEnabled || me.mfaPassed) && !me.mustChangePassword;
  return (
    <MeContext.Provider value={{ me, reload, offline }}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: '#001f54' }, headerTintColor: '#ffffff', headerTitleStyle: { fontFamily: FONT.display }, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Protected guard={inside}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="lesson/[id]" options={{ title: 'Lesson' }} />
          <Stack.Screen name="exam/[id]" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="result/[id]" options={{ title: 'Result' }} />
          <Stack.Screen name="live/[id]" options={{ title: 'Live class' }} />
          <Stack.Screen name="sessions" options={{ title: 'Personal sessions' }} />
          <Stack.Screen name="book" options={{ title: 'Book a session' }} />
          <Stack.Screen name="session/[id]" options={{ title: 'Personal session' }} />
          <Stack.Screen name="fees" options={{ title: 'My fees' }} />
          <Stack.Screen name="reports" options={{ title: 'Reports and attendance' }} />
          <Stack.Screen name="papers" options={{ title: 'My papers' }} />
          <Stack.Screen name="agreement" options={{ title: 'My agreement' }} />
          <Stack.Screen name="messages" options={{ title: 'Messages' }} />
          <Stack.Screen name="account" options={{ title: 'My account' }} />
          <Stack.Screen name="payments" options={{ title: 'Payments' }} />
          <Stack.Screen name="students" options={{ title: 'Students' }} />
        </Stack.Protected>
        <Stack.Protected guard={!inside}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </MeContext.Provider>
  );
}
