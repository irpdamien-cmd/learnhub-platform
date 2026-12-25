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
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#ff7a00' }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Image source={require('../../assets/logo.png')} style={{ width: 72, height: 72 }} accessibilityIgnoresInvertColors alt="" />
          <T kind="h1" color="#001f54" style={{ fontSize: 38, lineHeight: 44 }}>LearnHub</T>
        </View>
        {me && me.role !== 'STUDENT' && me.role !== 'TEACHER' ? (
          <Card title="This app is for students and teachers"><T>Other staff work on the LearnHub website. You can open it on this phone or on a computer.</T><Button label="Open the website" onPress={() => Linking.openURL(`${SERVER}/login`)} /><Button quiet label="Sign out" onPress={signOut} /></Card>
        ) : me && me.mustChangePassword && (!me.mfaEnabled || me.mfaPassed) ? (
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
            <Button label="Confirm code" onPress={async () => { await api('POST', '/auth/mfa/verify', { code }); await reload(); }} />
            <Button quiet label="Sign out" onPress={signOut} />
          </Card>
        ) : (
          <Card title="Sign in">
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Button label="Sign in" onPress={async () => { await signIn(email.trim(), password); await reload(); }} />
            <Button quiet label="I forgot my password" onPress={() => Linking.openURL(`${SERVER}/forgot`)} />
            <Button quiet label="Apply to LearnHub" onPress={() => Linking.openURL(`${SERVER}/register`)} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
