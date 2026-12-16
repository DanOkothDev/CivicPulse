import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { colors } from '../../theme/colors';

type HomeScreenProps = {
  onCapture: () => void;
  notice: string;
  onDismissNotice: () => void;
};

export default function HomeScreen({ onCapture, notice, onDismissNotice }: HomeScreenProps) {

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <View style={styles.brandMark}><Text style={styles.brandMarkText}>CP</Text></View>
          <View>
            <Text style={styles.brandName}>CivicPulse</Text>
            <Text style={styles.brandSub}>CAMERA</Text>
          </View>
        </View>

        <View style={styles.welcome}>
          <Text style={styles.eyebrow}>YOUR COMMUNITY, IN FOCUS</Text>
          <Text style={styles.heading}>Make a difference{ '\n' }where you live.</Text>
          <Text style={styles.intro}>Capture local issues and help your community get the attention it deserves.</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Capture issue"
          onPress={onCapture}
          style={({ pressed }) => [styles.captureButton, pressed && styles.captureButtonPressed]}
        >
          <Text style={styles.captureIcon}>＋</Text>
          <View style={styles.captureTextWrap}>
            <Text style={styles.captureTitle}>Capture Issue</Text>
            <Text style={styles.captureSubtitle}>Take a photo of a local issue</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </Pressable>
        {notice ? (
          <Pressable onPress={onDismissNotice} accessibilityRole="button" accessibilityLabel="Dismiss message">
            <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
          </Pressable>
        ) : null}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Your captures</Text>
          <Text style={styles.count}>0 pending</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.emptyIcon}><Text style={styles.emptyIconText}>▧</Text></View>
          <View style={styles.cardCopy}>
            <Text style={styles.cardTitle}>Nothing captured yet</Text>
            <Text style={styles.cardBody}>Your saved issue photos will appear here, ready to sync.</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Sync status</Text>
        <View style={styles.syncCard}>
          <View style={styles.syncIcon}><Text style={styles.syncIconText}>↻</Text></View>
          <View style={styles.cardCopy}>
            <Text style={styles.cardTitle}>Ready when you are</Text>
            <Text style={styles.cardBody}>Sign in when you’re ready to sync your captures.</Text>
          </View>
          <View style={styles.statusPill}><View style={styles.statusDot} /><Text style={styles.statusText}>Ready</Text></View>
        </View>

        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>Works offline</Text>
          <Text style={styles.infoBody}>You can capture photographs without internet or an account. Sign-in is only needed when you want to synchronize captures.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 36 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  brandMark: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  brandName: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  brandSub: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 2.1, marginTop: 2 },
  welcome: { marginTop: 38, marginBottom: 24 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  heading: { color: colors.text, fontSize: 31, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, marginTop: 10 },
  intro: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 10 },
  captureButton: { minHeight: 82, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 17, borderRadius: 18, backgroundColor: colors.primary, shadowColor: colors.primaryDark, shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  captureButtonPressed: { backgroundColor: colors.primaryDark, transform: [{ scale: 0.99 }] },
  captureIcon: { color: '#FFFFFF', fontSize: 29, fontWeight: '400', marginRight: 14 },
  captureTextWrap: { flex: 1 },
  captureTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  captureSubtitle: { color: '#E0EFF9', fontSize: 12, marginTop: 4 },
  arrow: { color: '#FFFFFF', fontSize: 30, marginLeft: 8 },
  notice: { color: colors.primaryDark, fontSize: 13, marginTop: 9, marginLeft: 4 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 29, marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  count: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 12 },
  card: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 25 },
  emptyIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.paleBlue, alignItems: 'center', justifyContent: 'center', marginRight: 13 },
  emptyIconText: { color: colors.primary, fontSize: 22 },
  cardCopy: { flex: 1 },
  cardTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  cardBody: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  syncCard: { flexDirection: 'row', alignItems: 'center', padding: 15, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  syncIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.successBackground, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  syncIconText: { color: colors.success, fontSize: 23 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, backgroundColor: colors.successBackground, paddingHorizontal: 9, paddingVertical: 6, marginLeft: 7 },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  statusText: { color: colors.success, fontSize: 10, fontWeight: '800' },
  infoCard: { padding: 16, backgroundColor: colors.paleBlue, borderRadius: 16, marginTop: 22 },
  infoTitle: { color: colors.primaryDark, fontSize: 14, fontWeight: '800' },
  infoBody: { color: colors.text, fontSize: 13, lineHeight: 20, marginTop: 6 },
});
