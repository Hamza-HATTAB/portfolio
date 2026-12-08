import { useFonts } from 'expo-font';
import { StyleSheet } from 'react-native';
import type { MobileTheme } from '@portfolio/mobile';

export const theme = {
  colors: {
    bg: '#F4F6F2',
    surface: '#FFFFFF',
    text: '#19251E',
    muted: '#526257',
    primary: '#19583B',
    onPrimary: '#FFFFFF',
    border: '#D5DDD5',
    focus: '#19583B',
    danger: '#A12B23',
    selected: '#E4EFE6',
  },
  headings: undefined,
} satisfies MobileTheme;

const productFonts = {
  ProductBody: 'https://raw.githubusercontent.com/google/fonts/main/ofl/barlow/Barlow-Regular.ttf',
  ProductHeading: 'https://raw.githubusercontent.com/google/fonts/main/ofl/barlowsemicondensed/BarlowSemiCondensed-SemiBold.ttf',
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
