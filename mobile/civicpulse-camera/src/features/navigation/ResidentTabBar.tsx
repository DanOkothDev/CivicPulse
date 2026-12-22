import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../../theme/colors';
import { RESIDENT_TABS, type ResidentTab } from './residentNavigation';

type ResidentTabBarProps = {
  activeTab: ResidentTab;
  onSelect: (tab: ResidentTab) => void;
};

export default function ResidentTabBar({ activeTab, onSelect }: ResidentTabBarProps) {
  return (
    <View style={styles.container} accessibilityRole="tablist">
      {RESIDENT_TABS.map((tab) => {
        const selected = tab.route === activeTab;
        return (
          <Pressable
            key={tab.route}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onSelect(tab.route)}
            style={styles.tab}
          >
            {tab.route === 'claim' ? (
              <LinearGradient colors={['#0968B5', '#064A92']} style={styles.claimIcon}>
                <Ionicons name={tab.icon} size={19} color={colors.surface} />
              </LinearGradient>
            ) : (
              <Ionicons
                name={tab.icon}
                size={21}
                color={selected ? colors.primary : colors.muted}
              />
            )}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[styles.label, selected && styles.selectedLabel]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 62,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingBottom: 3,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  claimIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  selectedLabel: { color: colors.primary, fontWeight: '800' },
});
