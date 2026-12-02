import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { theme } from '../../src/theme';
import { computeFileSha256, getSecureItem, setSecureItem } from '../../src/lib/platformStorage';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';

interface RestockTask {
  id: string;
  ean13: string | null;
  detectedLabel: string;
  issueType: string;
  shelfPriceCents: number | null;
  expectedPriceCents: number | null;
  confirmed: boolean;
}

interface ShelfAudit {
  id: string;
  bayCode: string;
  imageSha256: string;
  reviewStatus: string;
  reviewerInitials: string | null;
  tasks: RestockTask[];
}

function formatEur(cents: number | null) {
  if (cents === null) return '—';
  return `${(cents / 100).toFixed(2)} €`;
}

export default function RayonPulseScreen() {
  const [audit, setAudit] = useState<ShelfAudit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initials, setInitials] = useState('HRH');
  const [lastHash, setLastHash] = useState<string | null>(null);

  useEffect(() => {
    void getSecureItem('rayonpulse_last_hash').then(setLastHash);
    void loadLatestAudit();
  }, []);

  async function loadLatestAudit() {
    try {
      const res = await fetch(`${API_URL}/rayonpulse/audits`);
      if (!res.ok) return;
      const list = (await res.json()) as ShelfAudit[];
      if (list.length > 0) setAudit(list[0]);
    } catch {
      // API may be waking on free tier
    }
  }

  async function runFixture(fixtureId: 'bay-price-error' | 'bay-clean') {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/rayonpulse/audits/fixture/${fixtureId}`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { audit: ShelfAudit };
      setAudit(data.audit);
      await setSecureItem('rayonpulse_last_hash', data.audit.imageSha256);
      setLastHash(data.audit.imageSha256);
    } catch (e) {
      setError(`API unreachable (${(e as Error).message}). Start apps/api on ${API_URL}.`);
    } finally {
      setLoading(false);
    }
  }

  async function pickBayPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const sha = await computeFileSha256(asset.uri);
    await setSecureItem('rayonpulse_last_hash', sha);
    setLastHash(sha);
    if (!asset.base64) {
      await runFixture('bay-price-error');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/rayonpulse/audits/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bayCode: 'RAYON-A04',
          imageBase64: asset.base64,
          mimeType: asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { audit: ShelfAudit };
      setAudit(data.audit);
    } catch (e) {
      setError(`Upload failed (${(e as Error).message})`);
    } finally {
      setLoading(false);
    }
  }

  async function confirmAudit() {
    if (!audit || initials.trim().length < 2) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/rayonpulse/audits/${audit.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bayCode: audit.bayCode,
          confirmedSkuIds: audit.tasks.map((t) => t.id),
          reviewerInitials: initials.trim().toUpperCase(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as ShelfAudit;
      setAudit(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>RayonPulse AI — Bay Spot Audit</Text>
        <Text style={styles.subtitle}>
          Single-bay check (&lt;= 8 SKUs) · Integer-cent catalog diff · Operator confirmation
        </Text>

        <View style={styles.actionsRow}>
          <Pressable style={styles.btnPrimary} onPress={() => void runFixture('bay-price-error')}>
            <Text style={styles.btnPrimaryText}>Fixture: Price Error</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void runFixture('bay-clean')}>
            <Text style={styles.btnSecondaryText}>Fixture: Clean Bay</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void pickBayPhoto()}>
            <Text style={styles.btnSecondaryText}>Photo + SHA-256</Text>
          </Pressable>
        </View>

        {lastHash && (
          <Text style={styles.hashText} numberOfLines={1}>
            SHA-256: {lastHash}
          </Text>
        )}

        {loading && <ActivityIndicator size="small" color={theme.colors.accent} />}
        {error && <Text style={styles.errorText}>{error}</Text>}

        {audit && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Bay: {audit.bayCode}</Text>
              <View
                style={[
                  styles.badge,
                  audit.reviewStatus === 'HUMAN_CONFIRMED'
                    ? styles.badgeSuccess
                    : styles.badgeWarn,
                ]}
              >
                <Text style={styles.badgeText}>{audit.reviewStatus}</Text>
              </View>
            </View>

            <FlatList
              data={audit.tasks}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <View style={styles.taskRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskLabel}>{item.detectedLabel}</Text>
                    <Text style={styles.taskMeta}>
                      EAN: {item.ean13 ?? 'N/A'} · Shelf {formatEur(item.shelfPriceCents)} vs Cat{' '}
                      {formatEur(item.expectedPriceCents)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.issuePill,
                      item.issueType === 'OK'
                        ? styles.badgeSuccess
                        : item.issueType === 'PRICE_MISMATCH'
                          ? styles.badgeDanger
                          : styles.badgeWarn,
                    ]}
                  >
                    <Text style={styles.badgeText}>{item.issueType}</Text>
                  </View>
                </View>
              )}
            />

            {audit.reviewStatus !== 'HUMAN_CONFIRMED' && (
              <View style={styles.confirmRow}>
                <TextInput
                  style={styles.input}
                  value={initials}
                  onChangeText={setInitials}
                  placeholder="Initials"
                  maxLength={6}
                />
                <Pressable style={styles.btnPrimary} onPress={() => void confirmAudit()}>
                  <Text style={styles.btnPrimaryText}>Confirm & Create Tasks</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  container: { flex: 1, padding: theme.spacing.md, gap: theme.spacing.sm },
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
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: theme.colors.text },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: theme.radius.sm },
  badgeWarn: { backgroundColor: theme.colors.warningBg },
  badgeDanger: { backgroundColor: theme.colors.dangerBg },
  badgeSuccess: { backgroundColor: theme.colors.successBg },
  badgeText: { fontSize: 11, fontWeight: '700', color: theme.colors.text },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: 8,
  },
  taskLabel: { fontSize: 14, fontWeight: '600', color: theme.colors.text },
  taskMeta: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  issuePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: theme.radius.sm },
  confirmRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 },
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
