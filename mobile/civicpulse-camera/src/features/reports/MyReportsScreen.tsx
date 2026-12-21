import { useEffect, useRef, useState } from 'react';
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
import { ApiError, type ResidentReport } from '../../services/apiClient';
import { colors } from '../../theme/colors';

type MyReportsScreenProps = {
  accountUserId: number | null;
  token: string | null;
  onLoadReports: (token: string) => Promise<ResidentReport[]>;
  onSignIn: () => void;
};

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

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>My Reports</Text>
          <Text style={styles.subtitle}>Official reports you submitted</Text>
        </View>
        {sessionRequired ? (
          <View style={styles.stateContainer}>
            <Ionicons name="lock-closed-outline" size={46} color={colors.primary} />
            <Text style={styles.stateTitle}>Sign in to view your reports</Text>
            <Pressable onPress={onSignIn} style={styles.button} accessibilityRole="button">
              <Text style={styles.buttonText}>Sign in</Text>
            </Pressable>
          </View>
        ) : loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.stateText}>Loading your reports…</Text>
          </View>
        ) : error ? (
          <View style={styles.stateContainer}>
            <Ionicons name="alert-circle-outline" size={42} color="#A52B36" />
            <Text accessibilityLiveRegion="polite" style={styles.stateText}>{error}</Text>
            {error.includes('Sign in again') ? (
              <Pressable onPress={onSignIn} style={styles.secondaryButton} accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Sign in again</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => void loadReports(accountUserId, token)} style={styles.button} accessibilityRole="button">
              <Text style={styles.buttonText}>Retry</Text>
            </Pressable>
          </View>
        ) : reports.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.stateContainer}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadReports(accountUserId, token, true)} />}
          >
            <Ionicons name="clipboard-outline" size={54} color={colors.primary} />
            <Text style={styles.stateTitle}>No submitted reports</Text>
            <Text style={styles.stateText}>Private drafts appear in My Drafts and become reports only after you submit them.</Text>
          </ScrollView>
        ) : (
          <ScrollView
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadReports(accountUserId, token, true)} />}
          >
            {reports.map((report) => (
              <View key={report.id} style={styles.reportCard}>
                <View style={styles.reportHeader}>
                  <Text style={styles.category}>{report.category.name}</Text>
                  <Text style={styles.status}>{report.status.replace(/_/g, ' ')}</Text>
                </View>
                <Text style={styles.description}>{report.description || 'No description provided.'}</Text>
                <Text style={styles.date}>Report #{report.id} · {new Date(report.created_at).toLocaleString()}</Text>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  header: { minHeight: 72, justifyContent: 'center', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  stateContainer: { flexGrow: 1, padding: 28, alignItems: 'center', justifyContent: 'center', gap: 13 },
  stateTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  stateText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  list: { padding: 14, gap: 10 },
  reportCard: { padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 8 },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  category: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  status: { color: colors.primary, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  description: { color: colors.text, fontSize: 14, lineHeight: 20 },
  date: { color: colors.muted, fontSize: 11 },
  button: { minHeight: 44, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryButton: { minHeight: 40, paddingHorizontal: 15, paddingVertical: 9, borderRadius: 10, backgroundColor: colors.paleBlue, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
});
