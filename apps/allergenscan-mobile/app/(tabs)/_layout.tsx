import { Tabs } from 'expo-router';
import { chrome, theme } from '@/src/theme';

export default function TabLayout() {
  return <Tabs screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: theme.colors.primary,
    tabBarInactiveTintColor: theme.colors.muted,
    tabBarActiveBackgroundColor: theme.colors.selected,
    tabBarStyle: chrome.header, tabBarItemStyle: chrome.tab, tabBarLabelStyle: chrome.label,
  }}>
    <Tabs.Screen name="index" options={{ title: 'Réceptions', tabBarAccessibilityLabel: 'Réceptions' }} />
    <Tabs.Screen name="two" options={{ title: 'À vérifier', tabBarAccessibilityLabel: 'À vérifier' }} />
    <Tabs.Screen name="history" options={{ title: 'Historique', tabBarAccessibilityLabel: 'Historique' }} />
  </Tabs>;
}
