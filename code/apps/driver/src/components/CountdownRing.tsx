import React, { useEffect } from 'react';
import { Text } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { makeStyles } from '../theme';
import { EASE_OUT, SPRING } from '../motion';

/**
 * Compte à rebours visuel (L6-12) -- purement indicatif, comme le rappelle l'écran appelant : le
 * serveur seul est juge de l'expiration (spécification L3-07). Aucune bibliothèque de tracé
 * (aucune n'est présente dans le dépôt, D20 : générique au pilote, pas de dépendance nouvelle
 * sans nécessité) -- l'« anneau » est un simple cercle `View`, pas un arc proportionnel tracé.
 */
export interface CountdownRingProps {
  /** Jamais négatif à l'affichage -- un compte à rebours qui a dépassé zéro reste à zéro, la
   * décision d'expiration elle-même appartient au serveur. */
  remainingSeconds: number;
}

const URGENT_THRESHOLD_SECONDS = 10;

export function CountdownRing({ remainingSeconds }: CountdownRingProps) {
  const styles = useStyles();
  const clamped = Math.max(0, remainingSeconds);
  const urgent = clamped <= URGENT_THRESHOLD_SECONDS;
  // 29 novembre : chaque seconde fait battre le chiffre ; dans les dernières, tout l'anneau pulse
  // -- l'urgence se voit du coin de l'œil, sans lire le nombre.
  const tick = useSharedValue(1);
  const pulse = useSharedValue(1);

  useEffect(() => {
    tick.value = withSequence(withTiming(1.12, { duration: 90, easing: EASE_OUT }), withSpring(1, SPRING));
  }, [clamped, tick]);

  useEffect(() => {
    if (!urgent || clamped === 0) {
      cancelAnimation(pulse);
      pulse.value = withTiming(1);
      return;
    }
    pulse.value = withRepeat(withSequence(withTiming(1.06, { duration: 420, easing: EASE_OUT }), withTiming(1, { duration: 420 })), -1);
    return () => cancelAnimation(pulse);
  }, [urgent, clamped, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));
  const valueStyle = useAnimatedStyle(() => ({
    transform: [{ scale: tick.value }],
  }));

  return (
    <Animated.View style={[styles.ring, urgent ? styles.ringUrgent : null, ringStyle]} testID="countdown-ring">
      <Animated.Text style={[styles.value, valueStyle]} testID="countdown-value">
        {clamped}
      </Animated.Text>
      <Text style={styles.unit}>s</Text>
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  ring: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 5,
    borderColor: c.brand,
    backgroundColor: c.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringUrgent: {
    borderColor: c.danger,
    backgroundColor: c.dangerSoft,
  },
  value: {
    fontSize: 28,
    fontWeight: '700',
    color: c.ink,
  },
  unit: {
    fontSize: 12,
    color: c.muted,
  },
}));
