import { ComponentProps, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ApiError, type ResidentReport } from '../../services/apiClient';

type MyReportsScreenProps = {
  accountUserId: number | null;
  token: string | null;
  onLoadReports: (token: string) => Promise<ResidentReport[]>;
  onSignIn: () => void;
};

type IconName = ComponentProps<typeof Ionicons>['name'];

const NAVY = '#06214A';
const BLUE = '#0859A8';
const MUTED = '#5B7189';
const RED = '#A52B36';

// Colour and icon by status keyword; unknown statuses fall back to blue
function statusStyle(status: string): { color: string; background: string; icon: IconName } {
  if (/resolv|complet|closed/i.test(status)) return { color: '#146C2E', background: '#DCF5E6', icon: 'checkmark-circle' };
  if (/reject|declin|fail/i.test(status)) return { color: RED, background: '#FBE5E7', icon: 'close-circle' };
  if (/progress|assign|review/i.test(status)) return { color: '#8A5300', background: '#FFF0D6', icon: 'construct' };
  return { color: BLUE, background: '#E0F0FA', icon: 'paper-plane' };
}

export default function MyReportsScreen({
  accountUserId,
  token,
  onLoadReports,
  onSignIn,
}: MyReportsScreenProps) {
  const [reports, setReports] = useState<ResidentReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const context = useRef({ accountUserId, token });
  const requestSequence = useRef(0);

  async function loadReports(userId: number | null, requestToken: string | null, refresh = false) {
    const requestId = ++requestSequence.current;
    const isCurrent = () => (
      mounted.current
      && requestId === requestSequence.current
      && context.current.accountUserId === userId
      && context.current.token === requestToken
    );
    if (userId === null || requestToken === null) {
      if (isCurrent()) {
        setReports([]);
        setLoading(false);
        setRefreshing(false);
      }
      return;
    }

    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const result = await onLoadReports(requestToken);
      if (isCurrent()) setReports(result);
    } catch (reason) {
      if (isCurrent()) {
        setError(reason instanceof ApiError && reason.status === 401
          ? 'Your resident session has expired. Sign in again to view your reports.'
          : reason instanceof Error
            ? reason.message
            : 'Your reports could not be loaded. Please try again.');
      }
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    context.current = { accountUserId, token };
    requestSequence.current += 1;
    setReports([]);
    setError('');
    setLoading(true);
    if (accountUserId === null || token === null) {
      setLoading(false);
      return;
    }
    void loadReports(accountUserId, token);
  }, [accountUserId, token]);

  useEffect(() => () => {
    mounted.current = false;
    requestSequence.current += 1;
  }, []);

  const sessionRequired = accountUserId === null || token === null;
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={() => void loadReports(accountUserId, token, true)} />
  );

  const primary = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={styles.buttonWrap} accessibilityRole="button">
      <LinearGradient colors={['#0968B5', '#064A92']} style={styles.button}>
        <Text style={styles.buttonText}>{label}</Text>
      </LinearGradient>
    </Pressable>
  );
  const stateIcon = (name: IconName, color = BLUE) => (
    <View style={styles.stateIcon}>
      <Ionicons name={name} size={40} color={color} />
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>My Reports</Text>
          <Text style={styles.subtitle}>Official reports you submitted</Text>
        </View>
        {sessionRequired ? (
          <View style={styles.state}>
            {stateIcon('lock-closed')}
            <Text style={styles.stateTitle}>Sign in to view your reports</Text>
            {primary('Sign in', onSignIn)}
          </View>
        ) : loading ? (
          <View style={styles.state}>
            <ActivityIndicator size="large" color={BLUE} />
            <Text style={styles.stateText}>Loading your reports…</Text>
          </View>
        ) : error ? (
          <View style={styles.state}>
            {stateIcon('alert-circle', RED)}
            <Text accessibilityLiveRegion="polite" style={styles.stateText}>{error}</Text>
            {error.includes('Sign in again') ? (
              <Pressable onPress={onSignIn} style={[styles.button, styles.secondaryButton]} accessibilityRole="button">
                <Text style={styles.secondaryText}>Sign in again</Text>
              </Pressable>
            ) : null}
            {primary('Retry', () => void loadReports(accountUserId, token))}
          </View>
        ) : reports.length === 0 ? (
          <ScrollView contentContainerStyle={styles.state} refreshControl={refreshControl}>
            {stateIcon('clipboard')}
            <Text style={styles.stateTitle}>No submitted reports</Text>
            <Text style={styles.stateText}>Private drafts appear in My Drafts and become reports only after you submit them.</Text>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.list} refreshControl={refreshControl}>
            {reports.map((report) => {
              const status = statusStyle(report.status);
              return (
                <View key={report.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={[styles.icon, { backgroundColor: status.background }]}>
                      <Ionicons name={status.icon} size={24} color={status.color} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.category}>{report.category.name}</Text>
                      <Text style={styles.meta}>Report #{report.id}</Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: status.background }]}>
                      <Text style={[styles.badgeText, { color: status.color }]}>{report.status.replace(/_/g, ' ')}</Text>
                    </View>
                  </View>
                  <Text style={styles.description}>{report.description || 'No description provided.'}</Text>
                  <View style={styles.footer}>
                    <Ionicons name="time-outline" size={16} color={MUTED} />
                    <Text style={styles.meta}>{new Date(report.created_at).toLocaleString()}</Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const shadow = { elevation: 3, shadowColor: '#0D418F', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } };

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#E6F6FD' },
  content: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 8 },
  title: { color: NAVY, fontSize: 28, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: MUTED, fontSize: 15, marginTop: 4 },
  list: { padding: 20, paddingTop: 12, gap: 14 },
  card: { padding: 16, borderRadius: 22, backgroundColor: '#FFFFFF', ...shadow },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  category: { color: NAVY, fontSize: 16, fontWeight: '800', marginBottom: 2 },
  meta: { color: MUTED, fontSize: 12 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  badgeText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  description: { color: NAVY, fontSize: 14, lineHeight: 21, marginVertical: 14 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E6EFF7' },
  state: { flexGrow: 1, padding: 32, alignItems: 'center', justifyContent: 'center', gap: 12 },
  stateIcon: { width: 88, height: 88, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', ...shadow },
  stateTitle: { color: NAVY, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  stateText: { color: MUTED, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  buttonWrap: { alignSelf: 'stretch', marginTop: 8 },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryButton: { minHeight: 44, backgroundColor: '#D5ECFA' },
  secondaryText: { color: BLUE, fontSize: 13, fontWeight: '700' },
});