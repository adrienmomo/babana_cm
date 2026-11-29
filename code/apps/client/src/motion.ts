import {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  SlideInDown,
  SlideOutDown,
  ZoomIn,
} from 'react-native-reanimated';

/**
 * Mouvement de l'app Client (29 novembre), le même que l'app Chauffeur (`apps/driver/src/motion.ts`) : un seul vocabulaire, pour que chaque écran bouge de
 * la même façon. Tout passe par Reanimated (fil de l'interface, jamais le fil JavaScript) : sur un
 * téléphone d'entrée de gamme, une animation qui attend le JavaScript saccade dès que la carte ou le
 * temps réel le chargent.
 *
 * Règles :
 * - une entrée dure `DURATION.enter`, une sortie est plus courte (`DURATION.exit`) : on voit
 *   arriver, on ne regarde pas partir ;
 * - les listes entrent en cascade (`enterUp(index)`), plafonnée à `STAGGER_MAX` éléments -- au-delà,
 *   la cascade ralentirait la lecture au lieu de la guider ;
 * - « Réduire les animations » du téléphone est respecté partout (`ReduceMotion.System`).
 */
export const DURATION = {
  press: 120,
  exit: 180,
  base: 240,
  enter: 360,
  splash: 520,
} as const;

/** Décélération franche : l'élément arrive vite et se pose en douceur. */
export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);

/** Ressort des éléments qu'on manipule (bouton pressé, interrupteur, feuille). */
export const SPRING = {
  damping: 18,
  stiffness: 240,
  mass: 0.8,
  reduceMotion: ReduceMotion.System,
} as const;

const STAGGER_MS = 45;
const STAGGER_MAX = 8;

/** Entrée d'un bloc ou d'une ligne de liste : fondu + légère montée, en cascade selon `index`. */
export function enterUp(index = 0) {
  return FadeInDown.duration(DURATION.enter)
    .delay(Math.min(index, STAGGER_MAX) * STAGGER_MS)
    .easing(EASE_OUT)
    .withInitialValues({ transform: [{ translateY: 14 }] })
    .reduceMotion(ReduceMotion.System);
}

export const fadeIn = FadeIn.duration(DURATION.base).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
export const fadeOut = FadeOut.duration(DURATION.exit).reduceMotion(ReduceMotion.System);

/** Un bloc qui change de taille ou de place (bandeau qui apparaît, ligne retirée) glisse au lieu de sauter. */
export const layout = LinearTransition.duration(DURATION.base).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

/** Feuille du bas (panneau d'accueil, proposition, course) : elle monte du bord de l'écran. */
export const sheetIn = SlideInDown.duration(DURATION.enter + 60)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);
export const sheetOut = SlideOutDown.duration(DURATION.base).easing(EASE_IN_OUT).reduceMotion(ReduceMotion.System);

/** Bouton flottant sur la carte : il apparaît en grossissant, en cascade selon `index`. */
export function popIn(index = 0) {
  return ZoomIn.duration(DURATION.base)
    .delay(120 + Math.min(index, STAGGER_MAX) * STAGGER_MS)
    .easing(EASE_OUT)
    .reduceMotion(ReduceMotion.System);
}
