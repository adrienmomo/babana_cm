import type { LatLng } from './types';
import { DEFAULT_ZOOM } from './defaultZoom';

/**
 * Motos proches révélées (7 décembre) : l'accueil Client ouvre au zoom 17 (~±250 m, choisi le 3
 * décembre pour désigner un point rue par rue) alors que le serveur cherche les motos à 3 km --
 * « 1 en ligne », aucune moto à l'écran. `MapViewProps.reveal` élargit le cadrage juste assez pour
 * les montrer, **sans déplacer le centre** : sur l'accueil, le centre est le départ, sous le
 * réticule. Le calcul est ici, une fois, pour les trois fournisseurs.
 */

/** Marges (dp, ou px CSS) entre un point révélé et le bord de la carte. Verticale plus large : la
 * recherche flotte en haut de la carte de l'accueil, la feuille du bas la chevauche, et la moto
 * dessinée fait 50 de haut. */
export const REVEAL_MARGINS = { horizontal: 40, vertical: 96 } as const;

const TILE_SIZE = 256;

function mercatorX(longitude: number): number {
  return (longitude + 180) / 360;
}

function mercatorY(latitude: number): number {
  const sin = Math.sin((latitude * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

/**
 * Zoom entier le plus serré (au plus `maxZoom`) où tous les `points` tiennent dans la carte
 * centrée sur `center`, marges comprises. `null` : aucun point, ou une carte trop petite pour ses
 * marges. Le fournisseur n'applique ce zoom que s'il est plus large que le zoom courant -- jamais
 * il ne resserre une carte que le doigt a déjà élargie.
 */
export function zoomToReveal(
  center: LatLng,
  points: readonly LatLng[],
  viewport: { width: number; height: number },
  margins: { horizontal: number; vertical: number } = REVEAL_MARGINS,
  maxZoom: number = DEFAULT_ZOOM
): number | null {
  if (points.length === 0) return null;
  const halfWidth = viewport.width / 2 - margins.horizontal;
  const halfHeight = viewport.height / 2 - margins.vertical;
  if (halfWidth <= 0 || halfHeight <= 0) return null;

  let zoom = maxZoom;
  for (const point of points) {
    // Écart au centre en pixels au zoom 0 ; il double à chaque niveau.
    const dx = Math.abs(mercatorX(point.longitude) - mercatorX(center.longitude)) * TILE_SIZE;
    const dy = Math.abs(mercatorY(point.latitude) - mercatorY(center.latitude)) * TILE_SIZE;
    if (dx > 0) zoom = Math.min(zoom, Math.log2(halfWidth / dx));
    if (dy > 0) zoom = Math.min(zoom, Math.log2(halfHeight / dy));
  }
  return Math.max(0, Math.floor(zoom));
}
