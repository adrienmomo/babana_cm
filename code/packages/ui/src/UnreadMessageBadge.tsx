import React, { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { makeStyles } from './theme';

/** The server owns the unread count. Refresh after reconnect and when the app is foregrounded. */
export function useConversationUnread(load: () => Promise<number>, subscribe: (refresh: () => void) => () => void, enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    if (!enabled) return;
    let disposed = false;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      void load().then((unread) => {
        if (!disposed && request === revision) setCount(unread);
      }).catch(() => undefined);
    };
    const unsubscribe = subscribe(refresh);
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    refresh();
    return () => {
      disposed = true;
      app.remove();
      unsubscribe();
    };
  }, [load, subscribe, enabled]);
  return count;
}

export function UnreadMessageBadge({ count }: { count: number }) {
  const styles = useStyles();
  return count > 0 ? (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={styles.badge} testID="chat-unread-badge">
      <Text style={styles.label}>{count}</Text>
    </View>
  ) : null;
}

export function MessageGlyph() {
  const styles = useStyles();
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.glyph}>
      <View style={styles.tail} />
      <View style={styles.bubble}>
        {[0, 1, 2].map((dot) => <View key={dot} style={styles.dot} />)}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  glyph: { width: 22, height: 20 },
  bubble: {
    height: 16, borderRadius: 6, backgroundColor: c.brand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  tail: {
    position: 'absolute', bottom: 2, left: 4, width: 6, height: 6,
    transform: [{ rotate: '45deg' }], backgroundColor: c.brand,
  },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: c.onBrand },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: c.surface,
    borderRadius: 10,
    backgroundColor: '#B4232A',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  label: { color: '#FFFFFF', fontWeight: '800', fontSize: 10, fontVariant: ['tabular-nums'] },
}));
