import type { MapMarker, MapMarkerKind } from './types';

/**
 * Une couleur par rôle de repère, jamais deux rôles de la même couleur : le chauffeur (teal de
 * l'app), le point de prise en charge (bleu, comme le tracé qui y mène), l'arrivée (rouge adouci).
 *
 * Exportée pour les écrans qui dessinent eux-mêmes un repère par-dessus la carte -- le réticule de
 * désignation de l'accueil Client prend la couleur du point qu'il désigne : une seule palette,
 * jamais une copie locale qui divergerait.
 */
export const MAP_MARKER_COLORS: Readonly<Record<MapMarkerKind, string>> = {
  driver: '#078A8B',
  client: '#3E7BFA',
  pickup: '#3E7BFA',
  dropoff: '#E5484D',
  // Arrêt intermédiaire (L6-21) : ambre, distinct du départ, de l'arrivée et du chauffeur.
  stop: '#F59E0B',
  reticle: '#6B7280',
};

/** Repère à l'arrêt (`MapMarker.inactive`, 11 décembre : le chauffeur hors ligne) : gris ardoise,
 * distinct du gris du casque de la moto et du réticule. */
export const MAP_MARKER_INACTIVE_COLOR = '#94A3B8';

/** La couleur d'un repère : celle de son rôle, ou le gris d'un repère à l'arrêt. */
export function markerColorFor(marker: Pick<MapMarker, 'kind' | 'inactive'>): string {
  return marker.inactive ? MAP_MARKER_INACTIVE_COLOR : MAP_MARKER_COLORS[marker.kind];
}
