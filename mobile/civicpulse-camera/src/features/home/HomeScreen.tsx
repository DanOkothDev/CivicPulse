import { ComponentProps } from 'react';
import { Alert, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

type HomeScreenProps = {
  onCapture: () => void;
  pendingCount: number;
  notice: string;
  onDismissNotice: () => void;
  onLearnMore?: () => void;
};

type IconName = ComponentProps<typeof Ionicons>['name'];

const NAVY = '#06214A';
const BLUE = '#0D86C9';
const GREEN = '#178A2C';

const FEATURES: { icon: IconName; title: string; body: string; green?: boolean }[] = [
  { icon: 'camera', title: 'Capture Easily', body: 'Take clear photos\nwith location info' },
  { icon: 'location', title: 'Attach Location', body: 'Know exactly where\nthe issue is', green: true },
  { icon: 'cloud-upload', title: 'Sync When Online', body: 'Your reports sync\nwith CivicPulse' },
  { icon: 'shield-checkmark', title: 'Help Your Community', body: 'Contribute to a\nbetter county', green: true },
];

export default function HomeScreen({ onCapture, pendingCount, notice, onDismissNotice, onLearnMore }: HomeScreenProps) {
  const width = Math.min(useWindowDimensions().width, 480);
  // Converts a measurement on the 850px-wide mockup to this screen
  const s = (n: number) => (n * width) / 850;
  const text = (size: number, color = NAVY, weight: '400' | '700' = '400') => ({
    fontSize: s(size), color, fontWeight: weight, textAlign: 'center' as const,
  });
  const pressed = ({ pressed: p }: { pressed: boolean }) => ({ opacity: p ? 0.85 : 1, transform: [{ scale: p ? 0.98 : 1 }] });

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView style={styles.scroll} contentContainerStyle={{ width, alignSelf: 'center' }} bounces={false}>
        <Image
          source={require('./home-hero.png')}
          style={{ width, height: s(848) }}
          accessible
          accessibilityLabel="CivicPulse Camera. Offline ready. Capture local issues, build a better Kenya. Take photos of community issues with accurate location details."
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: s(33), marginTop: s(5), columnGap: s(19), rowGap: s(22) }}>
          {FEATURES.map((f) => (
            <View key={f.title} style={[styles.card, { width: s(382), height: s(239), borderRadius: s(34), paddingTop: s(7) }]}>
              <View style={{ width: s(95), height: s(95), borderRadius: s(48), alignItems: 'center', justifyContent: 'center', backgroundColor: f.green ? '#DCF5E6' : '#D3E9FC' }}>
                <Ionicons name={f.icon} size={s(70)} color={f.green ? GREEN : '#0D418F'} />
              </View>
              <Text allowFontScaling={false} style={[text(30, NAVY, '700'), { marginTop: s(5) }]}>{f.title}</Text>
              <Text allowFontScaling={false} style={[text(23), { lineHeight: s(28) }]}>{f.body}</Text>
              <View style={{ width: s(78), height: s(5), borderRadius: s(3), marginTop: s(14), backgroundColor: f.green ? GREEN : BLUE }} />
            </View>
          ))}
        </View>

        <Pressable accessibilityRole="button" onPress={onCapture} style={(state) => [{ marginHorizontal: s(33), marginTop: s(28) }, pressed(state)]}>
          <LinearGradient colors={['#0A9DB4', '#063B6B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.row, { height: s(105), borderRadius: s(53) }]}>
            <Ionicons name="camera" size={s(76)} color="#FFFFFF" />
            <View style={{ width: s(3), height: s(62), backgroundColor: '#FFFFFF', marginHorizontal: s(28) }} />
            <Text allowFontScaling={false} style={text(39, '#FFFFFF', '700')}>Start Capturing</Text>
            <Ionicons name="chevron-forward" size={s(48)} color="#FFFFFF" style={{ position: 'absolute', right: s(30) }} />
          </LinearGradient>
        </Pressable>
        <Text style={[text(23, NAVY, '700'), { marginTop: s(12) }]}>
          {pendingCount} {pendingCount === 1 ? 'capture' : 'captures'} pending
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={onLearnMore ?? (() => Alert.alert('CivicPulse Camera', 'Take photos of community issues with accurate location details.'))}
          style={(state) => [styles.row, styles.outline, { height: s(66), marginHorizontal: s(133), marginTop: s(23), borderRadius: s(33), gap: s(18), borderWidth: Math.max(1, s(2.5)) }, pressed(state)]}
        >
          <Ionicons name="information-circle" size={s(50)} color={NAVY} />
          <Text allowFontScaling={false} style={text(31, NAVY, '700')}>Learn More</Text>
        </Pressable>

        <Image
          source={require('./home-footer.png')}
          style={{ width, height: s(228), marginTop: -s(39), zIndex: -1 }}
          accessible
          accessibilityLabel="Powered by NexaLabs. CivicPulse, a NexaLabs innovation."
        />
      </ScrollView>

      {notice ? (
        <Pressable onPress={onDismissNotice} accessibilityRole="button" accessibilityLabel="Dismiss message" style={styles.toast}>
          <Text accessibilityLiveRegion="polite" style={styles.toastText}>{notice}</Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#CDE1FE' },
  scroll: { backgroundColor: '#EFF5FD' },
  card: { alignItems: 'center', backgroundColor: '#F6F9FF', borderWidth: 1, borderColor: '#FFFFFF', elevation: 3, shadowColor: '#0D418F', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  outline: { borderColor: NAVY, backgroundColor: '#F6F9FF' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 24, padding: 14, borderRadius: 14, backgroundColor: NAVY },
  toastText: { color: '#FFFFFF', fontSize: 13, textAlign: 'center' },
});
