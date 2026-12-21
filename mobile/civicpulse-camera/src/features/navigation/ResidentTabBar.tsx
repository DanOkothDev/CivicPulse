import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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
            <Ionicons
              name={tab.icon}
              size={21}
              color={selected ? colors.primary : colors.muted}
            />
            <Text style={[styles.label, selected && styles.selectedLabel]}>{tab.label}</Text>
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
  label: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  selectedLabel: { color: colors.primary, fontWeight: '800' },
});
