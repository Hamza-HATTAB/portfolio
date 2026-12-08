import { useFonts } from 'expo-font';
import { StyleSheet } from 'react-native';
import type { MobileTheme } from '@portfolio/mobile';

export const theme = {
  colors: {
    bg: '#F8F5EE',
    surface: '#FFFEFA',
    text: '#29251F',
    muted: '#665D50',
    primary: '#733B2E',
    onPrimary: '#FFFFFF',
    border: '#DDD2C2',
    focus: '#733B2E',
    danger: '#A12B23',
    selected: '#F1E2D6',
  },
  headings: 'serif',
} satisfies MobileTheme;

const productFonts = {
  ProductBody: 'https://raw.githubusercontent.com/adobe-fonts/source-sans/release/TTF/SourceSans3-Regular.ttf',
  ProductHeading: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spectral/Spectral-SemiBold.ttf',
};
const loadedTheme = { ...theme, body: 'ProductBody', headings: 'ProductHeading' };

export function useProductTheme() {
  const [loaded] = useFonts(productFonts);
  return loaded ? loadedTheme : theme;
}

export const chrome = StyleSheet.create({
  header: { backgroundColor: theme.colors.surface },
  tab: { minHeight: 48, minWidth: 48 },
  label: { fontSize: 14, fontWeight: '600' },
});
