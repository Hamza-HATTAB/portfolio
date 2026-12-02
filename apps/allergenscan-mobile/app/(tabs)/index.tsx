import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { theme } from '../../src/theme';
import { computeFileSha256, getSecureItem, setSecureItem } from '../../src/lib/platformStorage';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';

interface AllergenScanRecord {
  id: string;
  productName: string;
  imageSha256: string;
  ingredientsTextFr: string;
  precautionaryTextFr: string | null;
  matchedAllergens: string[];
  dateType: 'DLC' | 'DDM' | 'UNKNOWN';
  expiryIsoDate: string | null;
  reviewStatus: string;
  reviewerInitials: string | null;
}

export default function AllergenScanScreen() {
  const [scan, setScan] = useState<AllergenScanRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initials, setInitials] = useState('HRH');
  const [lastHash, setLastHash] = useState<string | null>(null);

  useEffect(() => {
    void getSecureItem('allergenscan_last_hash').then(setLastHash);
    void loadLatestScan();
  }, []);

  async function loadLatestScan() {
    try {
      const res = await fetch(`${API_URL}/allergenscan/scans`);
      if (!res.ok) return;
      const list = (await res.json()) as AllergenScanRecord[];
      if (list.length > 0) setScan(list[0]);
    } catch {
      // API may be waking on free tier
    }
  }

  async function runFixture(fixtureId: 'brioche-beurre' | 'sauce-cesar' | 'etiquette-floue') {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/allergenscan/scans/fixture/${fixtureId}`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { scan: AllergenScanRecord };
      setScan(data.scan);
      await setSecureItem('allergenscan_last_hash', data.scan.imageSha256);
      setLastHash(data.scan.imageSha256);
    } catch (e) {
      setError(`API unreachable (${(e as Error).message}). Start apps/api on ${API_URL}.`);
    } finally {
      setLoading(false);
    }
  }

  async function pickLabelPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const sha = await computeFileSha256(asset.uri);
    await setSecureItem('allergenscan_last_hash', sha);
    setLastHash(sha);
    if (!asset.base64) {
      await runFixture('brioche-beurre');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/allergenscan/scans/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: asset.base64,
          mimeType: asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { scan: AllergenScanRecord };
      setScan(data.scan);
    } catch (e) {
      setError(`Upload failed (${(e as Error).message})`);
    } finally {
      setLoading(false);
    }
  }

  async function confirmScan() {
    if (!scan || initials.trim().length < 2) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/allergenscan/scans/${scan.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmedAllergens: scan.matchedAllergens,
          confirmedDateType: scan.dateType,
          confirmedExpiryIsoDate: scan.expiryIsoDate,
          reviewerInitials: initials.trim().toUpperCase(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as AllergenScanRecord;
      setScan(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>AllergenScan FR — UE 1169/2011</Text>
        <Text style={styles.subtitle}>
          14 allergènes obligatoires · Distinction DLC / DDM · Validation opérateur requise
        </Text>

        <View style={styles.actionsRow}>
          <Pressable style={styles.btnPrimary} onPress={() => void runFixture('brioche-beurre')}>
            <Text style={styles.btnPrimaryText}>Brioche Beurre</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void runFixture('sauce-cesar')}>
            <Text style={styles.btnSecondaryText}>Sauce César (DLC)</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void runFixture('etiquette-floue')}>
            <Text style={styles.btnSecondaryText}>Étiquette Floue</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void pickLabelPhoto()}>
            <Text style={styles.btnSecondaryText}>Photo + SHA-256</Text>
          </Pressable>
        </View>

        {lastHash && (
          <Text style={styles.hashText} numberOfLines={1}>
            SHA-256 (raw photo discarded): {lastHash}
          </Text>
        )}

        {loading && <ActivityIndicator size="small" color={theme.colors.accent} />}
        {error && <Text style={styles.errorText}>{error}</Text>}

        {scan && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{scan.productName}</Text>
              <View
                style={[
                  styles.badge,
                  scan.reviewStatus === 'HUMAN_CONFIRMED'
                    ? styles.badgeSuccess
                    : styles.badgeWarn,
                ]}
              >
                <Text style={styles.badgeText}>{scan.reviewStatus}</Text>
              </View>
            </View>

            <Text style={styles.sectionLabel}>Ingrédients détectés (FR) :</Text>
            <Text style={styles.bodyText}>{scan.ingredientsTextFr}</Text>

            {scan.precautionaryTextFr && (
              <>
                <Text style={styles.sectionLabel}>Mentions « Peut contenir » :</Text>
                <Text style={styles.warnText}>{scan.precautionaryTextFr}</Text>
              </>
            )}

            <Text style={styles.sectionLabel}>Date & Conservation :</Text>
            <Text style={styles.bodyText}>
              {scan.dateType} — {scan.expiryIsoDate ?? 'Illisible / À vérifier'}
            </Text>

            <Text style={styles.sectionLabel}>Allergènes UE 1169/2011 détectés :</Text>
            <View style={styles.chipsRow}>
              {scan.matchedAllergens.map((alg) => (
                <View key={alg} style={styles.chipDanger}>
                  <Text style={styles.chipText}>{alg}</Text>
                </View>
              ))}
            </View>

            {scan.reviewStatus !== 'HUMAN_CONFIRMED' && (
              <View style={styles.confirmRow}>
                <TextInput
                  style={styles.input}
                  value={initials}
                  onChangeText={setInitials}
                  placeholder="Initiales"
                  maxLength={6}
                />
                <Pressable style={styles.btnPrimary} onPress={() => void confirmScan()}>
                  <Text style={styles.btnPrimaryText}>Valider la fiche</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  container: { padding: theme.spacing.md, gap: theme.spacing.sm },
  title: { fontSize: 20, fontWeight: '700', color: theme.colors.text },
  subtitle: { fontSize: 13, color: theme.colors.muted },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: 4 },
  btnPrimary: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.sm,
  },
  btnPrimaryText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
  btnSecondary: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.sm,
  },
  btnSecondaryText: { color: theme.colors.text, fontWeight: '500', fontSize: 13 },
  hashText: { fontSize: 11, color: theme.colors.muted, fontFamily: 'monospace' },
  errorText: { fontSize: 12, color: theme.colors.dangerText },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: theme.colors.text },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: theme.radius.sm },
  badgeWarn: { backgroundColor: theme.colors.warningBg },
  badgeSuccess: { backgroundColor: theme.colors.successBg },
  badgeText: { fontSize: 11, fontWeight: '700', color: theme.colors.text },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: theme.colors.muted, marginTop: 6 },
  bodyText: { fontSize: 14, color: theme.colors.text },
  warnText: { fontSize: 13, color: theme.colors.warningText, fontWeight: '600' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chipDanger: {
    backgroundColor: theme.colors.dangerBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.radius.sm,
  },
  chipText: { fontSize: 11, fontWeight: '700', color: theme.colors.dangerText },
  confirmRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10 },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    width: 80,
    backgroundColor: theme.colors.bg,
    color: theme.colors.text,
  },
});
