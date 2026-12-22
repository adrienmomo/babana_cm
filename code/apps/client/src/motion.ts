import { Easing, ReduceMotion } from 'react-native-reanimated';

/**
 * Mouvement de l'app Client (29 novembre), le même que l'app Chauffeur (`apps/driver/src/motion.ts`) : un seul vocabulaire, pour que chaque écran bouge de
 * la même façon. Tout passe par Reanimated (fil de l'interface, jamais le fil JavaScript) : sur un
 * téléphone d'entrée de gamme, une animation qui attend le JavaScript saccade dès que la carte ou le
 * temps réel le chargent.
 *
 * Règles :
 * - **aucun élément n'attend une animation pour être visible** (4 décembre) : plus d'animation
 *   d'entrée, de sortie ni de mise en page (`entering`, `exiting`, `layout`). Elles partent d'un
 *   état caché -- hors écran, transparent -- et ne montrent l'élément que si elles s'exécutent ;
 *   animations du système coupées (économiseur de batterie, options pour développeurs,
 *   accessibilité), la feuille d'accueil du client restait hors écran : écran blanc sous la carte,
 *   vu sur de vrais téléphones. Interdit par le lint et par
 *   `test/config/no-layout-animations.test.ts` ;
 * - ce qui bouge part toujours de son état visible : l'enfoncement sous le doigt, les ressorts,
 *   les valeurs partagées (`useSharedValue`) ;
 * - **les entrées passent par `Appear`** (@babana/ui, 22 décembre) : un bloc, une ligne de liste
 *   (`index` pour la cascade), une feuille, un bouton flottant. Elle part d'un état visible, ne joue
 *   rien quand le téléphone réduit les animations, et se rend dans son état final si l'animation
 *   ne s'exécute pas. Pas de sortie ni de transition de mise en page ;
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

