/**
 * Panneaux qu'on fait glisser du doigt (THIRD-PARTY, 27 décembre) : la feuille de l'écran de
 * commande monte sur la carte et redescend, le panneau « Qui va voyager ? » se referme vers le bas.
 *
 * Même mécanique que `SwipeButton` (app Chauffeur) : le doigt suivi par `PanResponder`, la position
 * par une valeur partagée de Reanimated, le retour sur ressort. Aucune bibliothèque de gestes en
 * plus. Le panneau est visible à chaque instant du geste : rien ne part d'un état caché
 * (`motion.ts`).
 */

/** Au-delà de ce glissement (px), le geste décide, même lent. */
export const SHEET_DRAG_DISTANCE = 48;
/** Au-delà de cette vitesse (px/ms), un geste court décide aussi : un « coup » de doigt. */
export const SHEET_FLICK_VELOCITY = 0.5;
/** En deçà (px), le doigt n'a pas bougé : c'est un appui. */
export const SHEET_TAP_SLOP = 6;

export type SheetDrag = 'up' | 'down' | 'tap' | null;

/** Ce que veut dire un geste relâché après `dy` px à la vitesse `vy` (positif : vers le bas). */
export function sheetDragIntent(dx: number, dy: number, vy: number): SheetDrag {
  if (Math.abs(dx) < SHEET_TAP_SLOP && Math.abs(dy) < SHEET_TAP_SLOP) return 'tap';
  // Le sens du dernier mouvement prime : un doigt monté puis redescendu d'un coup veut descendre.
  if (vy <= -SHEET_FLICK_VELOCITY) return 'up';
  if (vy >= SHEET_FLICK_VELOCITY) return 'down';
  if (dy <= -SHEET_DRAG_DISTANCE) return 'up';
  if (dy >= SHEET_DRAG_DISTANCE) return 'down';
  return null;
}
