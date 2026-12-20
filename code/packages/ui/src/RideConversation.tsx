import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QuickMessageChips, type QuickMessageOption } from './QuickMessages';
import { makeStyles } from './theme';
import { Avatar } from './Avatar';
import { t, useLocale } from '@babana/i18n';

type Role = 'driver' | 'client';

export interface ConversationMessage<Code extends string> {
  id: number;
  from: Role;
  text: string | null;
  code: Code | null;
  sentAt: string;
}

interface Page<Code extends string> {
  messages: ConversationMessage<Code>[];
  nextBefore: number | null;
  writable: boolean;
  interlocutor: string | null;
}

export type ConversationEvent = { type: 'refresh' } | { type: 'typing'; active: boolean };

interface Props<Code extends string> {
  role: Role;
  close: () => void;
  load: (before?: number) => Promise<Page<Code>>;
  send: (body: { text: string } | { code: Code }) => Promise<ConversationMessage<Code>>;
  subscribe: (listener: (event: ConversationEvent) => void) => () => void;
  typing: (active: boolean) => void;
  options: QuickMessageOption<Code>[];
  labels: Record<Code, string>;
  readOnly?: boolean;
  stopRequired?: boolean;
  markRead?: (through: number) => Promise<void>;
}

const TYPING_TIMEOUT = 3000;

export function RideConversation<Code extends string>({
  role, close, load, send, subscribe, typing, options, labels, readOnly, stopRequired, markRead,
}: Props<Code>) {
  const styles = useStyles();
  useLocale();
  const [page, setPage] = useState<Page<Code> | null>(null);
  const [messages, setMessages] = useState<ConversationMessage<Code>[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const lastRead = useRef(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [dot, setDot] = useState(0);
  const mounted = useRef(false);
  const sending = useRef(false);
  const version = useRef(0);
  const peerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTyping = useRef(0);
  const writable = page?.writable === true && !readOnly && !stopRequired;

  const merge = useCallback((items: ConversationMessage<Code>[]) => {
    setMessages((current) => {
      const byId = new Map([...current, ...items].map((message) => [message.id, message]));
      return [...byId.values()].sort((a, b) => b.id - a.id);
    });
  }, []);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const latest = await load();
      if (!mounted.current) return;
      merge(latest.messages);
      if (request === version.current) {
        setPage(latest);
        setError('');
      }
    } catch {
      if (mounted.current && request === version.current) setError(t('Impossible de charger la conversation.'));
    }
  }, [load, merge]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const unsubscribe = subscribe((event) => {
      if (event.type === 'refresh') {
        void refresh();
        return;
      }
      clearTimeout(peerTimer.current);
      setPeerTyping(event.active);
      if (event.active) peerTimer.current = setTimeout(() => setPeerTyping(false), TYPING_TIMEOUT);
    });
    const fallback = readOnly ? undefined : setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 15000);
    const appState = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'active') void refresh();
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      appState.remove();
      clearInterval(fallback);
      clearTimeout(peerTimer.current);
      clearTimeout(typingTimer.current);
      if (lastTyping.current) typing(false);
    };
  }, [refresh, subscribe, typing, readOnly]);

  useEffect(() => {
    if (!page || !foreground || !markRead) return;
    const through = page.messages.reduce((latest, item) => item.from === role ? latest : Math.max(latest, item.id), 0);
    if (through <= lastRead.current) return;
    const previous = lastRead.current;
    lastRead.current = through;
    void markRead(through).catch(() => {
      if (lastRead.current === through) lastRead.current = previous;
    });
  }, [foreground, markRead, page, role]);

  useEffect(() => {
    if (!peerTyping) return;
    const animation = setInterval(() => setDot((i) => (i + 1) % 3), 240);
    return () => clearInterval(animation);
  }, [peerTyping]);
  const stopTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    if (lastTyping.current) typing(false);
    lastTyping.current = 0;
  }, [typing]);
  useEffect(() => {
    if (!writable) stopTyping();
  }, [writable, stopTyping]);

  function changeDraft(value: string) {
    setDraft(value);
    if (!value.trim()) {
      stopTyping();
      return;
    }
    if (writable && Date.now() - lastTyping.current >= 800) {
      lastTyping.current = Date.now();
      typing(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1800);
  }
  async function submit(body: { text: string } | { code: Code }) {
    if (!writable || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    stopTyping();
    try {
      const message = await send(body);
      if (!mounted.current) return;
      merge([message]);
      if ('text' in body) setDraft((current) => current.trim() === body.text ? '' : current);
    } catch {
      if (mounted.current) setError(t('Envoi non confirmé. Vérifiez votre connexion ou réessayez.'));
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const olderCursor = before ?? (page?.nextBefore ?? null);
  const [historyEnd, setHistoryEnd] = useState(false);
  async function loadOlder() {
    if (olderCursor === null || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const older = await load(olderCursor);
      if (!mounted.current) return;
      merge(older.messages);
      setBefore(older.nextBefore);
      setHistoryEnd(older.nextBefore === null);
    } catch {
      if (mounted.current) setError(t('Impossible de charger les anciens messages.'));
    } finally {
      if (mounted.current) setLoadingOlder(false);
    }
  }

  const name = page?.interlocutor || (role === 'driver' ? t('Client') : t('Chauffeur'));
  const sendingDisabled = busy || !draft.trim();
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      {/* Edge-to-edge (18 décembre) : la fenêtre du Modal couvre les barres système ; la
          conversation reste entre elles. */}
      <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.safe}>
      {/* `padding` sur Android aussi : en edge-to-edge, la fenêtre ne rétrécit plus sous le clavier. */}
      <KeyboardAvoidingView style={styles.screen} behavior="padding">
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Retour')} onPress={close} style={styles.back}>
            <Text style={styles.backLabel}>‹</Text>
          </Pressable>
          <Avatar name={name} photoUrl={null} size={42} />
          <View style={styles.headerText}>
            <Text numberOfLines={1} style={styles.title}>{name}</Text>
            <Text style={styles.subtitle}>{t('Conversation de course')}</Text>
          </View>
        </View>
        {page === null && !error ? <ActivityIndicator /> : null}
        <FlatList
          inverted
          style={styles.thread}
          contentContainerStyle={styles.threadContent}
          data={messages}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <View style={[styles.bubble, item.from === role ? styles.own : styles.peer]}>
              <Text style={styles.body}>{item.text ?? (item.code ? labels[item.code] : '')}</Text>
              <Text style={styles.time}>{new Date(item.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
            </View>
          )}
          ListEmptyComponent={page ? <Text style={styles.hint}>{t('Aucun message pour le moment')}</Text> : null}
          ListFooterComponent={olderCursor !== null && !historyEnd ? (
            <Pressable accessibilityRole="button" onPress={loadOlder} disabled={loadingOlder} style={styles.action}>
              <Text style={styles.brandLabel}>{loadingOlder ? t('Chargement…') : t('Messages précédents')}</Text>
            </Pressable>
          ) : null}
        />
        {peerTyping && page?.writable && !readOnly ? (
          <View style={styles.typing} accessibilityLabel={t('Votre interlocuteur écrit…')} accessibilityLiveRegion="polite">
            {[0, 1, 2].map((i) => <View key={i} style={[styles.dot, i === dot && styles.dotActive]} />)}
          </View>
        ) : null}
        {error ? (
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.action}>
            <Text style={styles.error}>{error} {t('Actualiser')}</Text>
          </Pressable>
        ) : null}
        {writable ? (
          <View style={styles.composer}>
            <QuickMessageChips options={options} appearance="conversation" disabled={busy} onSend={(code) => submit({ code })} />
            <View style={styles.inputRow}>
              <TextInput value={draft} onChangeText={changeDraft} multiline maxLength={1000} accessibilityLabel={t('Votre message')}
                placeholder={t('Votre message…')} placeholderTextColor={styles.hint.color} style={styles.input} />
              <Pressable accessibilityRole="button" accessibilityLabel={t('Envoyer')}
                disabled={sendingDisabled} style={[styles.send, sendingDisabled && styles.sendDisabled]}
                onPress={() => submit({ text: draft.trim() })}>
                <Text style={sendingDisabled ? styles.sendDisabledLabel : styles.sendLabel}>↑</Text>
              </Pressable>
            </View>
          </View>
        ) : page ? <Text style={styles.hint}>{page.writable && stopRequired ? t('Arrêtez-vous pour écrire.') : t('Conversation en lecture seule')}</Text> : null}
      </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  safe: { flex: 1, backgroundColor: c.surface },
  screen: { flex: 1, backgroundColor: c.canvas },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingHorizontal: 12,
    paddingVertical: 12, backgroundColor: c.brandSoft, borderBottomWidth: 1, borderColor: c.brandBorder,
  },
  back: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: c.surface,
    justifyContent: 'center', alignItems: 'center',
  },
  backLabel: { color: c.brandText, fontSize: 31, lineHeight: 36 },
  headerText: { flex: 1, gap: 3 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  title: { color: c.ink, fontSize: 19, fontWeight: '800' },
  subtitle: { color: c.brandText, fontSize: 12, fontWeight: '600' },
  brandLabel: { color: c.brandText, fontWeight: '700', textAlign: 'center' },
  thread: { flex: 1, backgroundColor: c.isDark ? c.canvas : '#F1F6F6' },
  threadContent: { paddingHorizontal: 16, paddingVertical: 18, gap: 10 },
  bubble: {
    maxWidth: '84%', minWidth: 68, paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 19, borderWidth: 1, borderColor: c.border, gap: 2,
  },
  own: { alignSelf: 'flex-end', backgroundColor: c.brandSoft, borderColor: c.brandBorder, borderBottomRightRadius: 5 },
  peer: { alignSelf: 'flex-start', backgroundColor: c.surface, borderBottomLeftRadius: 5 },
  body: { color: c.ink, fontSize: 16, lineHeight: 23 },
  time: { alignSelf: 'flex-end', color: c.inkSoft, fontSize: 10, fontVariant: ['tabular-nums'] },
  composer: { backgroundColor: c.surface, borderTopWidth: 1, borderColor: c.border, padding: 12, gap: 10 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1, color: c.ink, backgroundColor: c.surfaceMuted, minHeight: 46, maxHeight: 120,
    borderRadius: 23, borderWidth: 1, borderColor: c.border, paddingHorizontal: 15, paddingVertical: 10, fontSize: 16,
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { backgroundColor: c.surfaceMuted },
  sendLabel: { color: c.onBrand, fontSize: 24, fontWeight: '800' },
  sendDisabledLabel: { color: c.muted, fontSize: 24, fontWeight: '800' },
  hint: { color: c.muted, textAlign: 'center', padding: 12 },
  error: { color: c.dangerText, textAlign: 'center' },
  typing: {
    alignSelf: 'flex-start', flexDirection: 'row', gap: 5, padding: 12, marginHorizontal: 16,
    marginBottom: 8, backgroundColor: c.surface, borderRadius: 16, borderBottomLeftRadius: 4,
    borderWidth: 1, borderColor: c.border,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.brand, opacity: 0.25 },
  dotActive: { opacity: 1, transform: [{ translateY: -2 }] },
}));