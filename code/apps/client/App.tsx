/**
 * Babana -- application Client. Racine de l'app : la navigation (L6-00) est montée ici, dans
 * `SafeAreaProvider` pour que `react-native-safe-area-context` (dépendance de
 * `@react-navigation/native-stack`) fonctionne dès le premier écran.
 *
 * `GestureHandlerRootView` (27 décembre) : les feuilles glissées (`@gorhom/bottom-sheet`) suivent
 * le doigt par `react-native-gesture-handler`, qui exige cette racine au-dessus de tout écran.
 *
 * @format
 */

import React, { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@babana/ui';
import { AppFrame, ThemedStatusBar, themeStorage } from './src/appearance';
import { AppNavigator } from './src/navigation';
import { BrandSplash } from './src/components/BrandSplash';

function App() {
  // Splash animé (29 novembre), le même que l'app Chauffeur : prend le relais de l'écran de
  // lancement natif, s'efface quand la session est résolue, puis se démonte.
  const [sessionResolved, setSessionResolved] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const onSessionResolved = useCallback(() => setSessionResolved(true), []);
  const onSplashDone = useCallback(() => setSplashDone(true), []);

  return (
    <GestureHandlerRootView style={styles.root}>
    <ThemeProvider storage={themeStorage}>
      <SafeAreaProvider>
        <ThemedStatusBar />
        <AppFrame>
          <AppNavigator onSessionResolved={onSessionResolved} />
        </AppFrame>
        {splashDone ? null : <BrandSplash ready={sessionResolved} onDone={onSplashDone} />}
      </SafeAreaProvider>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });

export default App;
