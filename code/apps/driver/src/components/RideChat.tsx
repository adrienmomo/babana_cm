import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { asRideId } from '@babana/navigation';
import { Button } from '@babana/ui';
import { onRideChatNotification } from '../push/firebase';
import { locationTracker } from '../location/tracker';
import { generateIdempotencyKey, quickMessageLabels, quickMessagesFor } from '@babana/api-client';
import { RideConversation, useConversationUnread, type ConversationEvent } from '@babana/ui';
import { http, type realtime } from '@babana/contracts';
import { apiClient } from '../auth';
import { onRealtimeConnectionStateChange, onRealtimeMessage, realtimeClient } from '../realtime';
import { CHAT_STOP_FIX_MAX_AGE_MS, CHAT_STOP_MAX_ACCURACY_METERS, CHAT_STOP_MAX_SPEED_MPS } from '../../config';
import { t, useLocale } from '@babana/i18n';

const role = 'driver' as const;

const openConversations = new Set<string>();
const readListeners = new Set<(rideId: string) => void>();

export function useRideChatUnread(rideId: string, enabled = true) {
  const load = useCallback(async () => {
    const page = await apiClient.request('rideChat', { pathParams: { rideId }, query: { unreadOnly: 1 } });
    return http.RideChatUnreadSchema.parse(page).unread;
  }, [rideId]);
  const subscribe = useCallback((refresh: () => void) => {
    const onRead = (id: string) => { if (id === rideId) refresh(); };
    readListeners.add(onRead);
    const offMessages = onRealtimeMessage((event) => {
      if (event.type === 'chat.updated' && event.payload.rideId === rideId) refresh();
    });
    const offState = onRealtimeConnectionStateChange((state) => {
      if (state === 'connected') refresh();
    });
    return () => { readListeners.delete(onRead); offMessages(); offState(); };
  }, [rideId]);
  return useConversationUnread(load, subscribe, enabled);
}

export function RideChatNotice() {
  useLocale();
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const clear = (id: string) => setNotice((current) => current === id ? null : current);
    readListeners.add(clear);
    return () => { readListeners.delete(clear); };
  }, []);
  useEffect(() => onRideChatNotification((id) => {
    if (!openConversations.has(id)) setOpen(id);
    setNotice(null);
  }), []);
  useEffect(() => onRealtimeMessage((event) => {
    if (event.type === 'chat.updated' && event.payload.from !== role &&
        AppState.currentState === 'active' && !openConversations.has(event.payload.rideId)) {
      setNotice(event.payload.rideId);
    }
  }), []);
  return <>
    {notice && !open ? <Button label={t('Nouveau message · Ouvrir')} variant="secondary"
      onPress={() => { setOpen(notice); setNotice(null); }} /> : null}
    {open ? <RideChat key={open} rideId={asRideId(open)} onClose={() => setOpen(null)} /> : null}
  </>;
}

export function RideChat({ rideId, onClose, readOnly, stopRequired }: {
  rideId: realtime.ChatSendMessage['payload']['rideId'];
  onClose: () => void;
  readOnly?: boolean;
  stopRequired?: boolean;
}) {
  useEffect(() => {
    openConversations.add(rideId);
    return () => { openConversations.delete(rideId); };
  }, [rideId]);
  const [stationary, setStationary] = useState(false);
  useEffect(() => {
    if (readOnly) return;
    let stale: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = locationTracker.subscribeRideFix((fix) => {
      const speed = fix.speedMetersPerSecond;
      setStationary(speed !== null && speed >= 0 && speed < CHAT_STOP_MAX_SPEED_MPS
        && fix.accuracyMeters <= CHAT_STOP_MAX_ACCURACY_METERS);
      clearTimeout(stale);
      stale = setTimeout(() => setStationary(false), CHAT_STOP_FIX_MAX_AGE_MS);
    });
    return () => { unsubscribe(); clearTimeout(stale); };
  }, [rideId, readOnly]);
  const load = useCallback(async (before?: number) => http.RideChatSchema.parse(
    await apiClient.request('rideChat', { pathParams: { rideId }, query: before ? { before } : {} }),
  ), [rideId]);
  const markRead = useCallback(async (through: number) => {
    await apiClient.request('markRideChatRead', { pathParams: { rideId }, body: { through } });
    readListeners.forEach((listener) => listener(rideId));
  }, [rideId]);
  const lastAttempt = useRef<{ body: string; key: string } | null>(null);
  const send = useCallback(async (body: { text: string } | { code: realtime.QuickMessageCode }) => {
    const encoded = JSON.stringify(body);
    if (lastAttempt.current?.body !== encoded) {
      lastAttempt.current = { body: encoded, key: generateIdempotencyKey() };
    }
    const message = http.RideChatMessageSchema.parse(await apiClient.request('sendRideChat', {
      pathParams: { rideId }, body, idempotencyKey: lastAttempt.current.key,
    }));
    lastAttempt.current = null;
    return message;
  }, [rideId]);
  const subscribe = useCallback((listener: (event: ConversationEvent) => void) => {
    const unsubMessage = onRealtimeMessage((event) => {
      if (event.type === 'chat.peer.typing' && event.payload.rideId === rideId) {
        listener({ type: 'typing', active: event.payload.active });
      }
      if ((event.type === 'chat.updated' || event.type === 'ride.completed' || event.type === 'ride.cancelled') && event.payload.rideId === rideId) {
        listener({ type: 'refresh' });
      }
    });
    const unsubState = onRealtimeConnectionStateChange((state) => {
      if (state === 'connected') listener({ type: 'refresh' });
    });
    return () => { unsubMessage(); unsubState(); };
  }, [rideId]);
  const typing = useCallback((active: boolean) => {
    if (realtimeClient.getState() === 'connected') realtimeClient.send('chat.typing', { rideId, active });
  }, [rideId]);
  // I18N-EN : libellés dans la langue courante, relus à chaque rendu.
  const labels = quickMessageLabels();
  const options = quickMessagesFor(role).map((code) => ({ code, label: labels[code] }));
  return <RideConversation role={role} close={onClose} load={load} send={send} subscribe={subscribe} markRead={markRead}
    typing={typing} options={options} labels={labels} readOnly={readOnly} stopRequired={stopRequired ?? !stationary} />;
}
