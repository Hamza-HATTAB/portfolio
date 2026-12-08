import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, MobileRoot } from '@portfolio/mobile';
import { sessionKey } from '@/src/lib/platformStorage';
import { chrome, theme, useProductTheme } from '@/src/theme';

export { ErrorBoundary } from 'expo-router';
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const productTheme = useProductTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg }} edges={['top', 'left', 'right']}>
    <StatusBar style="dark" />
    <MobileRoot theme={productTheme} product="AllergenScan FR" sessionKey={sessionKey}>
      <Stack screenOptions={{
        contentStyle: { backgroundColor: theme.colors.bg },
        headerStyle: chrome.header, headerTintColor: theme.colors.primary, headerBackVisible: false,
        headerLeft: () => <Button label="Retour" onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }} />,
      }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="espace" options={{ title: 'Espace de travail' }} />
        <Stack.Screen name="deliveries/[id]/capture" options={{ title: 'Photo de l’étiquette' }} />
        <Stack.Screen name="labels/[id]/review" options={{ title: 'Revue de l’étiquette' }} />
        <Stack.Screen name="labels/[id]/history" options={{ title: 'Révisions de l’étiquette' }} />
      </Stack>
    </MobileRoot>
  </SafeAreaView>;
}
