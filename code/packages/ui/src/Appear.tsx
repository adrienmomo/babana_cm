import React, { createContext, useContext, useEffect, useState } from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/**
 * Entrée animée qui ne cache jamais rien (MOTION, 22 décembre) -- le retour des entrées retirées
 * le 4 décembre (WHITE-SCREEN).
 *
 * Les animations d'entrée de Reanimated (`entering`) partent d'un état caché et ne montrent
 * l'élément que si elles s'exécutent : animations du système coupées, la feuille d'accueil du
 * client restait hors écran. Elles restent interdites (`.eslintrc.cjs`,
 * `test/config/no-layout-animations.test.ts`). Ici, trois filets :
 *
 * 1. **pas d'animation quand le téléphone n'en veut pas** : « Réduire les animations » ou échelle
 *    des transitions à zéro (`useReducedMotion`) -- l'élément est rendu tel quel, sans Reanimated ;
 * 2. **départ visible** : l'élément part d'une opacité partielle et de quelques pixels de décalage,
 *    jamais de l'opacité nulle ni du bord de l'écran. Au pire, il reste un peu pâle et décalé ;
 * 3. **échéance** : passé `délai + durée + APPEAR_BACKSTOP_MS`, si l'animation n'est pas arrivée
 *    à son terme, l'élément est rendu à nouveau sans Reanimated, dans son état final. Ses enfants
 *    sont remontés une fois -- seulement dans ce cas, jamais quand l'animation a joué. Une entrée
 *    imbriquée dans une entrée tombée en panne est rendue d'emblée dans son état final : la même
 *    panne la frapperait, et chaque niveau ajouterait son échéance à la précédente.
 *
 * Les valeurs partagées sont passées directement dans le style (Reanimated 4) : aucune fonction
 * `'worklet'`, donc rien qui dépende du greffon Babel de l'app qui charge ce paquet.
 *
 * Pas de sortie ni de transition de mise en page : une sortie doit garder l'élément à l'écran
 * après son retrait, ce qu'aucun de ces filets ne couvre.
 */

export type AppearKind = 'up' | 'fade' | 'sheet' | 'pop';

/** Point de départ de chaque entrée : toujours visible. */
const FROM: Record<AppearKind, { opacity: number; translateY: number; scale: number }> = {
  /** Bloc ou ligne de liste : légère montée. */
  up: { opacity: 0.6, translateY: 14, scale: 1 },
  /** Logo, titre d'étape, bandeau : fondu seul. */
  fade: { opacity: 0.5, translateY: 0, scale: 1 },
  /** Feuille du bas : elle monte de quelques dizaines de pixels, opaque d'un bout à l'autre. */
  sheet: { opacity: 1, translateY: 40, scale: 1 },
  /** Bouton flottant, coche de réussite : il grossit un peu. */
  pop: { opacity: 0.6, translateY: 0, scale: 0.85 },
};

export const APPEAR_DURATION: Record<AppearKind, number> = { up: 360, fade: 240, sheet: 420, pop: 240 };
const POP_DELAY_MS = 120;
const STAGGER_MS = 45;
/** Au-delà, la cascade ralentirait la lecture au lieu de la guider. */
const STAGGER_MAX = 8;
/** Marge laissée à l'animation avant de la déclarer en panne (même filet que le splash). */
export const APPEAR_BACKSTOP_MS = 1_200;

const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);

export function appearDelay(kind: AppearKind, index: number): number {
  return (kind === 'pop' ? POP_DELAY_MS : 0) + Math.min(Math.max(index, 0), STAGGER_MAX) * STAGGER_MS;
}

/** Vrai sous une entrée rendue sans Reanimated (téléphone sans animations, ou échéance dépassée). */
const StaticAppear = createContext(false);

type Props = ViewProps & {
  children?: React.ReactNode;
  kind?: AppearKind;
  /** Rang dans une cascade (liste, cartes d'un écran) : chaque rang entre un peu après le précédent. */
  index?: number;
  style?: StyleProp<ViewStyle>;
};

export function Appear({ kind = 'up', index = 0, style, children, ...props }: Props) {
  const systemReduced = useReducedMotion();
  const underStatic = useContext(StaticAppear);
  const reduced = systemReduced || underStatic;
  const [fallback, setFallback] = useState(false);
  // Une seule entrée, au montage : un changement de rang ou de genre ne la rejoue pas.
  const [entry] = useState(() => ({ delay: appearDelay(kind, index), duration: APPEAR_DURATION[kind] }));
  const from = FROM[kind];
  const opacity = useSharedValue(reduced ? 1 : from.opacity);
  const translateY = useSharedValue(reduced ? 0 : from.translateY);
  const scale = useSharedValue(reduced ? 1 : from.scale);

  useEffect(() => {
    if (reduced) return;
    const { delay, duration } = entry;
    const config = { duration, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
    opacity.value = withDelay(delay, withTiming(1, config));
    translateY.value = withDelay(delay, withTiming(0, config));
    scale.value = withDelay(delay, withTiming(1, config));
    const backstop = setTimeout(() => {
      const arrived = opacity.value >= 0.999 && Math.abs(translateY.value) < 0.5 && scale.value >= 0.999;
      if (!arrived) setFallback(true);
    }, delay + duration + APPEAR_BACKSTOP_MS);
    return () => {
      clearTimeout(backstop);
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      cancelAnimation(scale);
    };
  }, [reduced, entry, opacity, translateY, scale]);

  if (reduced || fallback) {
    return (
      <View {...props} style={style}>
        <StaticAppear.Provider value>{children}</StaticAppear.Provider>
      </View>
    );
  }
  return (
    <Animated.View {...props} style={[style, { opacity, transform: [{ translateY }, { scale }] }]}>
      {children}
    </Animated.View>
  );
}
