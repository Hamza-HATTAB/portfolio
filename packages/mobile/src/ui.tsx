import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type ImageSourcePropType, type TextInputProps,
} from 'react-native';
import { createClient, formatDate, messageFor, type Client, type Session } from './api';
import { previewPhoto, readSession, writeSession, type Photo } from './storage';

export type MobileTheme = {
  colors: { bg: string; surface: string; text: string; muted: string; primary: string;
    onPrimary: string; border: string; focus: string; danger: string; selected: string };
  headings?: string;
  body?: string;
};

const Design = createContext<ReturnType<typeof makeStyles> | null>(null);
const Workspace = createContext<{ session: Session; client: Client; disconnect: () => Promise<void> } | null>(null);

function useStyles() {
  const styles = useContext(Design);
  if (!styles) throw new Error('Mobile theme is missing');
  return styles;
}

export function useWorkspace() {
  const workspace = useContext(Workspace);
  if (!workspace) throw new Error('Workspace is missing');
  return workspace;
}

export function MobileRoot({ theme, product, sessionKey, children }:
  { theme: MobileTheme; product: string; sessionKey: string; children: ReactNode }) {
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [workspaceId, setWorkspaceId] = useState(process.env.EXPO_PUBLIC_WORKSPACE_ID ?? '');
  const [token, setToken] = useState('');
  const client = useMemo(() => session ? createClient(session) : null, [session]);

  useEffect(() => {
    void readSession(sessionKey).then((saved) => setSession(saved ? JSON.parse(saved) : null))
      .catch((problem: unknown) => { setError(messageFor(problem)); setSession(null); });
  }, [sessionKey]);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const credentials = { workspaceId: workspaceId.trim(), token: token.trim() };
      const { data } = await createClient(credentials).get<Omit<Session, 'token'>>('/me');
      const verified = { ...credentials, ...data };
      await writeSession(sessionKey, JSON.stringify(verified));
      setSession(verified);
      setToken('');
    } catch (problem) {
      setError(messageFor(problem));
    } finally { setBusy(false); }
  }

  async function disconnect() {
    await writeSession(sessionKey, null);
    setSession(null);
  }

  return <Design.Provider value={styles}>
    {session && client ? <Workspace.Provider key={JSON.stringify([session.workspaceId, session.userId])}
      value={{ session, client, disconnect }}>{children}</Workspace.Provider> : (
      <Page title={product}>
        {session === undefined ? <Feedback loading /> : <Panel title="Espace de travail">
          <Field label="Identifiant de l’espace" value={workspaceId} onChangeText={setWorkspaceId} autoCapitalize="none" />
          <Field label="Jeton d’accès personnel" value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" />
          <Button label="Se connecter" primary disabled={busy || !workspaceId.trim() || !token.trim()} onPress={() => void connect()} />
          <Feedback error={error} loading={busy} />
        </Panel>}
      </Page>
    )}
  </Design.Provider>;
}

export function WorkspaceSettings() {
  const { session, disconnect } = useWorkspace();
  const [error, setError] = useState('');
  return <Page title="Espace de travail">
    <Panel title={session.workspaceId}>
      <Button label="Déconnecter cet espace" onPress={() => void disconnect().catch((problem) => setError(messageFor(problem)))} />
      <Feedback error={error} />
    </Panel>
  </Page>;
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  const s = useStyles();
  return <ScrollView style={s.page} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={s.title}>{title}</Text>
    {children}
  </ScrollView>;
}

export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  const s = useStyles();
  return <View style={s.panel}>
    {title && <Text accessibilityRole="header" style={s.heading}>{title}</Text>}
    {children}
  </View>;
}

export function Copy({ children, muted, selectable }: { children: ReactNode; muted?: boolean; selectable?: boolean }) {
  const s = useStyles();
  return <Text selectable={selectable} style={[s.text, muted && s.muted]}>{children}</Text>;
}

const statusSymbols: Record<string, string> = {
  COMPLETE: '✓', READY: '✓', REVIEWED: '✓', SIGNED: '✓', CONFIRMED: '✓', DONE: '✓',
  NO_FINDINGS: '✓', FAILED: '!', REVIEW_REQUIRED: '!', UNAVAILABLE: '!', UNRESOLVED: '!',
  DRAFT: '…', OPEN: '…', PENDING: '…', QUEUED: '…', RUNNING: '…', ASSIGNED: '→', DISMISSED: '×',
};

export function Status({ children, state }: { children: ReactNode; state?: string }) {
  const s = useStyles();
  const icon = state && statusSymbols[state];
  return <Text accessibilityLabel={typeof children === 'string' ? children : undefined}
    accessibilityLiveRegion="polite" style={s.status}>{icon ? `${icon}  ` : ''}{children}</Text>;
}

export function Row({ children }: { children: ReactNode }) {
  const s = useStyles();
  return <View style={s.row}>{children}</View>;
}

export function Button({ label, onPress, primary, selected, disabled }: {
  label: string; onPress: () => void; primary?: boolean; selected?: boolean; disabled?: boolean;
}) {
  const s = useStyles();
  const [focused, setFocused] = useState(false);
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
    disabled={disabled} accessibilityState={{ selected, disabled }}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [s.control, selected && s.selected, primary && s.primary,
      disabled && s.disabled, pressed && s.pressed, focused && s.focus]}>
    <Text style={[s.buttonText, primary && s.onPrimary, disabled && s.muted]}>{label}</Text>
  </Pressable>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const s = useStyles();
  const [focused, setFocused] = useState(false);
  return <View style={s.field}>
    <Text style={s.text}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)} style={[s.control, s.input, props.multiline && s.multiline, focused && s.focus]} />
  </View>;
}

export function Feedback({ error, loading, retry }: { error?: string; loading?: boolean; retry?: () => void }) {
  const s = useStyles();
  return <>
    {loading && <ActivityIndicator accessibilityLabel="Chargement en cours" color={s.status.color} />}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!!error && retry && <Button label="Réessayer" onPress={retry} />}
  </>;
}

export function LocalPhoto({ photo, label }: { photo: Photo; label: string }) {
  const [source, setSource] = useState<{ id: string; uri: string }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let uri: string | undefined;
    setError('');
    void previewPhoto(photo).then((value) => {
      if (active) { uri = value; setSource({ id: photo.id, uri: value }); }
      else if (Platform.OS === 'web') URL.revokeObjectURL(value);
    }).catch((problem: unknown) => { if (active) setError(messageFor(problem)); });
    return () => {
      active = false;
      if (uri && Platform.OS === 'web') URL.revokeObjectURL(uri);
    };
  }, [photo]);
  return source?.id === photo.id ? <PhotoInspector source={{ uri: source.uri }} label={label} /> : <Feedback error={error} />;
}

export function ServerPhoto({ id, label, region }: { id: string; label: string; region?: Region | null }) {
  const { client } = useWorkspace();
  const [source, setSource] = useState<{ id: string; uri: string }>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const controller = new AbortController();
    let uri: string | undefined;
    setError('');
    void client.response(`/assets/${encodeURIComponent(id)}/view`, { signal: controller.signal })
      .then((response) => response.blob()).then((blob) => {
        if (controller.signal.aborted) return;
        uri = URL.createObjectURL(blob);
        setSource({ id, uri });
      }).catch((problem: unknown) => { if (!controller.signal.aborted) setError(messageFor(problem)); });
    return () => { controller.abort(); if (uri) URL.revokeObjectURL(uri); };
  }, [client, id]);
  if (Platform.OS === 'web') {
    return source?.id === id ? <PhotoInspector key={id} source={{ uri: source.uri }} label={label} region={region} />
      : <Feedback error={error} loading={!error} />;
  }
  return <PhotoInspector key={id} source={client.assetSource(id)} label={label} region={region} />;
}

export type Region = { x: number; y: number; w: number; h: number };

function PhotoInspector({ source, label, region }: { source: ImageSourcePropType; label: string; region?: Region | null }) {
  const s = useStyles();
  const [zoom, setZoom] = useState(1);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState(1);
  const [error, setError] = useState('');
  const width = Math.min(frame.width, frame.height * ratio) * zoom;
  const height = width / ratio;
  const x = region ? region.x + region.w / 2 : 0.5;
  const y = region ? region.y + region.h / 2 : 0.5;
  // At 1× the full image is visible. Zoom centers on the selected shelf tag.
  const left = zoom === 1 ? (frame.width - width) / 2 : Math.min(0, Math.max(frame.width - width, frame.width / 2 - x * width));
  const top = zoom === 1 ? (frame.height - height) / 2 : Math.min(0, Math.max(frame.height - height, frame.height / 2 - y * height));
  return <>
    <View style={s.photo} onLayout={({ nativeEvent }) => setFrame(nativeEvent.layout)}>
      <Image source={source} accessible accessibilityLabel={label} resizeMode="contain"
        onLoad={({ nativeEvent }) => {
          const { width, height } = nativeEvent.source;
          if (width > 0 && height > 0) setRatio(width / height);
        }}
        onError={() => setError('Impossible d’afficher cette photo.')}
        style={{ position: 'absolute', left, top, width, height }} />
    </View>
    <Feedback error={error} />
    <Row>
      <Button label="Zoom arrière" disabled={zoom <= 1} onPress={() => setZoom((value) => Math.max(value - 0.5, 1))} />
      <Button label="Zoom avant" disabled={zoom >= 4} onPress={() => setZoom((value) => Math.min(value + 0.5, 4))} />
    </Row>
  </>;
}

export function Stamp({ value, zone }: { value: string; zone?: string }) {
  return <Copy muted>{formatDate(value, zone)}</Copy>;
}

function makeStyles({ colors: c, headings, body }: MobileTheme) {
  return StyleSheet.create({
    page: { backgroundColor: c.bg, flex: 1 },
    content: { padding: 16, paddingBottom: 32, gap: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
    title: { color: c.text, fontSize: 32, fontWeight: headings === 'ProductHeading' ? 'normal' : '700', fontFamily: headings },
    panel: { backgroundColor: c.surface, borderRadius: 12, borderColor: c.border, borderWidth: 1, gap: 12, padding: 16 },
    heading: { color: c.text, fontSize: 22, fontWeight: headings === 'ProductHeading' ? 'normal' : '600', fontFamily: headings },
    text: { color: c.text, fontSize: 16, fontFamily: body },
    muted: { color: c.muted },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    control: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center',
      borderRadius: 6, borderWidth: 2, borderColor: c.border, backgroundColor: c.surface },
    primary: { backgroundColor: c.primary, borderColor: c.primary },
    selected: { backgroundColor: c.selected, borderColor: c.primary },
    disabled: { backgroundColor: c.bg, borderColor: c.border },
    pressed: { opacity: 0.75 },
    focus: { borderColor: c.focus, outlineColor: c.focus, outlineWidth: 2, outlineStyle: 'solid' },
    buttonText: { color: c.text, fontSize: 16, fontWeight: '600', fontFamily: body },
    onPrimary: { color: c.onPrimary },
    field: { gap: 4 },
    input: { color: c.text, fontSize: 16, fontFamily: body, width: '100%' },
    multiline: { minHeight: 88, textAlignVertical: 'top' },
    error: { fontSize: 16, color: c.danger, fontFamily: body },
    status: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6,
      backgroundColor: c.selected, color: c.primary, fontSize: 16, fontFamily: body },
    photo: { width: '100%', height: 240, borderRadius: 12, backgroundColor: c.bg, overflow: 'hidden' },
  });
}
