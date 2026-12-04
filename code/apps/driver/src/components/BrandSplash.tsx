import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { DURATION, EASE_IN_OUT, EASE_OUT } from '../motion';

const logo = require('../assets/logo.png');

/** Même largeur que le logo du lancement natif (branding/generate.py, SPLASH_LOGO_DP) : le passage
 * de l'écran natif à celui-ci ne doit pas bouger d'un pixel. */
export const SPLASH_LOGO_WIDTH = 170;
const LOGO_RATIO = 54 / 170;

/** Couleurs du lancement natif (values/colors.xml, values-night, SplashBackground côté iOS). Le
 * lancement suit le thème du téléphone, pas celui choisi dans l'app : celui-ci n'est pas encore lu. */
const BACKGROUND = { light: '#FFFFFF', dark: '#121417' } as const;

/** En dessous de ce délai, l'app est prête avant qu'on ait vu le logo : on le laisse le temps d'un
 * regard, sans retenir le chauffeur. */
const MIN_VISIBLE_MS = 450;
/** Au-delà, l'attente se remarque : une barre discrète montre que l'app travaille. */
const SHOW_PROGRESS_AFTER_MS = 900;
/** Le voile se retire au plus tard ce délai après le début de sa sortie, que son fondu ait rendu la
 * main ou non (4 décembre) : animations du système coupées, un fondu peut ne jamais rappeler sa fin,
 * et ce voile opaque laissait l'app entière blanche. */
const EXIT_BACKSTOP_MS = 1_200;

type Props = {
  /** La session est résolue (connecté ou non) : l'app peut se montrer. */
  ready: boolean;
  /** Fin de la sortie : le splash peut être démonté. */
  onDone: () => void;
};

/**
 * Splash animé (29 novembre) : reprend exactement l'écran de lancement natif (le logo complet,
 * centré), le fait respirer tant que la session se charge, puis s'efface en s'agrandissant pour
 * découvrir l'app. Posé au-dessus de la navigation, il ne retarde rien : l'app se monte dessous.
 */
export function BrandSplash({ ready, onDone }: Props) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [mountedAt] = useState(() => Date.now());
  const done = useRef(false);
  const logoScale = useSharedValue(1);
  const logoOpacity = useSharedValue(1);
  const backdrop = useSharedValue(1);
  const progress = useSharedValue(0);
  const progressOpacity = useSharedValue(0);

  // Attente : le logo respire, et une barre apparaît si l'attente dure.
  useEffect(() => {
    logoOpacity.value = withDelay(
      DURATION.enter,
      withRepeat(
        withSequence(withTiming(0.72, { duration: 900, easing: EASE_IN_OUT }), withTiming(1, { duration: 900, easing: EASE_IN_OUT })),
        -1
      )
    );
    progressOpacity.value = withDelay(SHOW_PROGRESS_AFTER_MS, withTiming(1, { duration: DURATION.base }));
    progress.value = withDelay(SHOW_PROGRESS_AFTER_MS, withRepeat(withTiming(1, { duration: 1100, easing: EASE_IN_OUT }), -1));
  }, [logoOpacity, progress, progressOpacity]);

  // Sortie : le logo grandit et s'efface, le fond se retire, l'app apparaît dessous.
  useEffect(() => {
    if (!ready) return;
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - mountedAt));
    // Une seule fin : celle du fondu, ou le filet si le fondu ne la donne jamais.
    const finish = () => {
      if (done.current) return;
      done.current = true;
      onDone();
    };
    const backstop = setTimeout(finish, wait + EXIT_BACKSTOP_MS);
    const timer = setTimeout(() => {
      cancelAnimation(logoOpacity);
      cancelAnimation(progress);
      progressOpacity.value = withTiming(0, { duration: DURATION.exit });
      logoScale.value = withTiming(1.18, {
        duration: DURATION.splash,
        easing: EASE_OUT,
      });
      logoOpacity.value = withTiming(0, {
        duration: DURATION.splash - 80,
        easing: EASE_OUT,
      });
      backdrop.value = withDelay(
        120,
        withTiming(0, { duration: DURATION.splash - 120, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(finish);
        })
      );
    }, wait);
    return () => {
      clearTimeout(timer);
      clearTimeout(backstop);
    };
  }, [ready, mountedAt, onDone, backdrop, logoOpacity, logoScale, progress, progressOpacity]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));
  const barStyle = useAnimatedStyle(() => ({
    opacity: progressOpacity.value,
    transform: [{ translateX: -40 + progress.value * 80 }],
  }));

  return (
    <Animated.View
      testID="brand-splash"
      pointerEvents={ready ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: BACKGROUND[scheme] }, backdropStyle]}
    >
      <Animated.Image
        source={logo}
        accessibilityLabel="Babana"
        resizeMode="contain"
        style={[{ width: SPLASH_LOGO_WIDTH, height: SPLASH_LOGO_WIDTH * LOGO_RATIO }, logoStyle]}
      />
      <View style={styles.track}>
        <Animated.View style={[styles.bar, barStyle]} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  // Sous le logo, hors de son emplacement : le logo reste exactement là où le lancement natif l'a mis.
  track: {
    position: 'absolute',
    top: '58%',
    width: 80,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
  },
  bar: {
    width: 40,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#12A2A3',
    marginLeft: 20,
  },
});
