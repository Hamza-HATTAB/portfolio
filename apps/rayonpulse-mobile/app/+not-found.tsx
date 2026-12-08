import { router } from 'expo-router';
import { Button, Page } from '@portfolio/mobile';

export default function NotFound() {
  return <Page title="Page introuvable"><Button label="Revenir à l’accueil" onPress={() => router.replace('/')} /></Page>;
}
