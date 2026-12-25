import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, SERVER, signIn, signOut } from '../api';
import { useMe } from '../me';
import { Button, Card, Field, T } from '../ui';

export default function Login() {
  const { me, reload } = useMe();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [fresh, setFresh] = useState('');
  const [error, setError] = useState('');
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#ff7a00' }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Image source={require('../../assets/logo.png')} style={{ width: 72, height: 72 }} accessibilityIgnoresInvertColors alt="" />
          <T kind="h1" color="#001f54" style={{ fontSize: 38, lineHeight: 44 }}>LearnHub</T>
        </View>
        {me && me.mfaNeeded && !me.mfaEnabled ? (
          <Card title="Set up your sign-in code">
            <T>Your work handles money or student records, so LearnHub asks for a 6-digit code from an authenticator app each time you sign in. Install Google Authenticator or Microsoft Authenticator first.</T>
            {setup ? (
              <>
                <Button label="Add LearnHub to my authenticator app" onPress={() => Linking.openURL(setup.uri)} />
                <T>Or type this key in the app by hand:</T>
                <T kind="bold" selectable>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</T>
                <Field label="6-digit code from the app" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" maxLength={12} />
                <Button label="Confirm code" onPress={async () => { await api('POST', '/auth/mfa/verify', { code }); setCode(''); await reload(); }} />
              </>
            ) : <Button label="Start" onPress={async () => setSetup(await api('POST', '/auth/mfa/setup', {}))} />}
            <Button quiet label="Sign out" onPress={signOut} />
          </Card>
        ) : me && me.mustChangePassword && !me.mfaNeeded ? (
          <Card title="Choose your own password">
            <T>You signed in with the first password LearnHub gave you. Choose a new password that only you know.</T>
            <Field label="First password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Field label="New password" value={fresh} onChangeText={setFresh} secureTextEntry autoComplete="new-password" />
            <T kind="soft">At least 10 characters, with a number or symbol.</T>
            {!!error && <T color="#b42318">{error}</T>}
            <Button label="Save my password" onPress={async () => { try { setError(''); await api('POST', '/auth/password', { current: password, password: fresh }); setPassword(''); setFresh(''); await reload(); } catch (e: any) { setError(e.message); } }} />
            <Button quiet label="Sign out" onPress={signOut} />
          </Card>
        ) : me ? (
          <Card title="Enter your code">
            <T>Open your authenticator app and type the 6-digit code for LearnHub.</T>
            <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" maxLength={12} />
            <Button label="Confirm code" onPress={async () => { await api('POST', '/auth/mfa/verify', { code }); setCode(''); await reload(); }} />
            <Button quiet label="Sign out" onPress={signOut} />
          </Card>
        ) : (
          <Card title="Sign in">
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Button label="Sign in" onPress={async () => { await signIn(email.trim(), password); setPassword(''); await reload(); }} />
            <Button quiet label="I forgot my password" onPress={() => Linking.openURL(`${SERVER}/forgot`)} />
            <Button quiet label="Apply to LearnHub" onPress={() => Linking.openURL(`${SERVER}/register`)} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
