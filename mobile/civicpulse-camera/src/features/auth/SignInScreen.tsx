import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { AuthSession } from './authService';
import { colors } from '../../theme/colors';

type SignInScreenProps = {
  onBack: () => void;
  onSignIn: (email: string, password: string) => Promise<AuthSession>;
};

export default function SignInScreen({ onBack, onSignIn }: SignInScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  async function submit() {
    if (!email.trim() || !password) {
      setErrorMessage('Enter the email and password for your verified resident account.');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    try {
      await onSignIn(email, password);
      setPassword('');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Sign-in failed. Check your connection and try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable
            onPress={onBack}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Back to camera home"
            disabled={loading}
          >
            <Ionicons name="arrow-back" size={22} color={colors.primaryDark} />
          </Pressable>

          <LinearGradient
            colors={['#0A9DB4', '#063B6B']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.brand}
          >
            <Ionicons name="shield-checkmark" size={34} color="#FFFFFF" />
          </LinearGradient>
          <Text style={styles.title}>Sign in to CivicPulse</Text>
          <Text style={styles.subtitle}>
            Use your verified resident account from the CivicPulse website.
            Camera capture remains available offline without signing in.
          </Text>

          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="mail-outline" size={19} color={colors.muted} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor="#8193A2"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                accessibilityLabel="Email"
                style={styles.input}
                editable={!loading}
                returnKeyType="next"
              />
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="lock-closed-outline" size={19} color={colors.muted} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor="#8193A2"
                secureTextEntry={!passwordVisible}
                textContentType="password"
                accessibilityLabel="Password"
                style={styles.input}
                editable={!loading}
                onSubmitEditing={() => void submit()}
                returnKeyType="go"
              />
              <Pressable
                onPress={() => setPasswordVisible((visible) => !visible)}
                accessibilityRole="button"
                accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                hitSlop={8}
              >
                <Ionicons
                  name={passwordVisible ? 'eye-off-outline' : 'eye-outline'}
                  size={21}
                  color={colors.muted}
                />
              </Pressable>
            </View>

            {errorMessage ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Ionicons name="alert-circle-outline" size={20} color="#A52B36" />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={() => void submit()}
              disabled={loading}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.submitButton,
                pressed && !loading && styles.pressed,
                loading && styles.disabled,
              ]}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Text style={styles.submitText}>Sign in</Text>
                  <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
                </>
              )}
            </Pressable>
            <Text style={styles.securityNote}>
              Your password is sent only to CivicPulse for sign-in and is never saved on this device.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, paddingBottom: 36 },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paleBlue, marginBottom: 26 },
  brand: { width: 62, height: 62, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 9, marginBottom: 28 },
  form: { gap: 12 },
  label: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 4 },
  inputWrap: { minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 11 },
  input: { flex: 1, minHeight: 50, color: colors.text, fontSize: 15 },
  errorBox: { borderWidth: 1, borderColor: '#F0C9CC', backgroundColor: '#FFF1F1', borderRadius: 13, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  errorText: { flex: 1, color: '#8C202A', fontSize: 13, lineHeight: 19 },
  submitButton: { minHeight: 52, borderRadius: 27, marginTop: 7, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  submitText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  pressed: { opacity: 0.86 },
  disabled: { opacity: 0.62 },
  securityNote: { color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 5 },
});
