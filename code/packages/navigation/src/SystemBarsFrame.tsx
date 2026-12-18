import React, { createContext, useContext, useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

/**
 * Cadre des barres système (18 décembre). Android 15 et plus dessinent l'app sous la barre d'état
 * et sous la barre de navigation (edge-to-edge, imposé dès le SDK cible 35) : l'heure passait sur
 * les en-têtes, et les boutons du bas sous les boutons du téléphone. Ce cadre retire les marges
 * système une fois pour toute l'app, peint la zone de la barre d'état et celle de la barre de
 * navigation, puis annonce des marges nulles aux écrans -- les en-têtes de navigation ne les
 * ajoutent donc pas une seconde fois. Rendu identique sur les versions plus anciennes d'Android.
 *
 * Le clavier, sur Android : en edge-to-edge la fenêtre ne rétrécit plus sous lui
 * (`adjustResize` sans effet) -- le cadre remonte le contenu de sa hauteur, comme le faisait la
 * fenêtre. Sur iOS, rien ne change : les écrans s'en occupent (`KeyboardAvoidingView`).
 *
 * Une fenêtre `Modal` est une autre fenêtre, hors de ce cadre : elle garde ses marges elle-même
 * (`SafeAreaView` de react-native-safe-area-context, `KeyboardAvoidingView` en `padding`).
 */
const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

const StatusBarTintContext = createContext<(color: string | null) => void>(() => undefined);

export interface SystemBarsFrameProps {
  /** Fond de l'app, peint aussi sous les deux barres. */
  color: string;
  children: React.ReactNode;
}

export function SystemBarsFrame({ color, children }: SystemBarsFrameProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useAndroidKeyboardHeight();
  const [tint, setTint] = useState<string | null>(null);

  return (
    <View
      testID="system-bars-frame"
      style={[
        styles.frame,
        { backgroundColor: color, paddingBottom: insets.bottom + keyboard, paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      <View testID="system-bars-status-area" style={{ height: insets.top, backgroundColor: tint ?? color }} />
      <SafeAreaInsetsContext.Provider value={NO_INSETS}>
        <StatusBarTintContext.Provider value={setTint}>
          <View style={styles.content}>{children}</View>
        </StatusBarTintContext.Provider>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/** Hauteur du clavier au-dessus de la barre de navigation (React Native la retire déjà), 0 fermé. */
function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * Teinte la zone de la barre d'état tant qu'il est monté -- ce que faisait `StatusBar
 * backgroundColor`, sans effet en edge-to-edge. Le dernier monté l'emporte ; démonté, la zone
 * reprend le fond de l'app.
 */
export function StatusBarTint({ color }: { color: string }) {
  const setTint = useContext(StatusBarTintContext);
  useEffect(() => {
    setTint(color);
    return () => setTint(null);
  }, [color, setTint]);
  return null;
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  content: { flex: 1 },
});
