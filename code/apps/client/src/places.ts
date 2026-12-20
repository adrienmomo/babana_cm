import type { http } from '@babana/contracts';
import type { LatLng } from '@babana/maps';
import { apiClient } from './auth';
import type { RidePoint } from './navigation/types';
import { t } from '@babana/i18n';

/**
 * Adresses enregistrées du client (FAVORITE-PLACES, 20 décembre) : Maison, Travail et des lieux
 * nommés, gardés par le serveur (`/me/places`) -- un nouveau téléphone les retrouve. Le serveur
 * décide du remplacement de Maison et Travail et du plafond (invariant 3) ; ici, on lit et on envoie.
 */

// Douala, aucune permission de localisation nécessaire pour l'afficher -- même point que
// nearbyDriversQueryExample (@babana/contracts), pas une valeur inventée pour cet écran.
export const DOUALA_DEFAULT_CENTER: LatLng = { latitude: 4.0511, longitude: 9.7679 };

export const PLACE_GLYPHS: Record<http.ClientPlaceKind, string> = { home: '🏠', work: '💼', other: '★' };

/** Le nom affiché (I18N-EN) : Maison et Travail portent leur nom français côté serveur, traduit ici ;
 * un lieu nommé garde le nom que le client lui a donné. */
export function placeName(place: Pick<http.ClientPlace, 'kind' | 'name'>): string {
  if (place.kind === 'home') return t('Maison');
  if (place.kind === 'work') return t('Travail');
  return place.name;
}

export async function fetchPlaces(): Promise<http.ClientPlace[]> {
  const response = (await apiClient.request('clientPlaces')) as http.ClientPlacesResponse;
  return response.places;
}

export async function savePlace(body: http.SaveClientPlaceRequest): Promise<http.ClientPlace> {
  const response = (await apiClient.request('saveClientPlace', { body })) as http.SaveClientPlaceResponse;
  return response.place;
}

export async function deletePlace(id: number): Promise<http.ClientPlace[]> {
  const response = (await apiClient.request('deleteClientPlace', { pathParams: { id: String(id) } })) as http.ClientPlacesResponse;
  return response.places;
}

/** Le point de course d'une adresse : sa position, et son lieu comme libellé (ce que verra le chauffeur). */
export function placeToPoint(place: http.ClientPlace): RidePoint {
  return { position: { latitude: place.latitude, longitude: place.longitude }, label: place.label };
}
