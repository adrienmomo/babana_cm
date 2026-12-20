import { z } from 'zod';

/**
 * Adresses enregistrées du client (FAVORITE-PLACES, 20 décembre) : « Maison », « Travail » et des
 * lieux nommés, chacun avec un repère facultatif (« portail bleu après la boulangerie »). Une seule
 * Maison et un seul Travail : en enregistrer un nouveau remplace l'ancien. Le nombre d'autres lieux
 * est plafonné par le serveur (`babana.client_places_max`, PLACES_LIMIT_REACHED). Un chauffeur n'en
 * a pas (401).
 *
 * GET /me/places -- Maison, puis Travail, puis les autres.
 * POST /me/places -- enregistre ; 201 `{ place }`. Avec `id` : modifie ce lieu (son type ne change
 *   pas, ni remplacement ni plafond) ; 200, PLACE_NOT_FOUND s'il n'est pas au client.
 * POST /me/places/{id}/delete -- efface ; la liste à jour.
 */
export const ClientPlaceKindSchema = z.enum(['home', 'work', 'other']);
export type ClientPlaceKind = z.infer<typeof ClientPlaceKindSchema>;

export const ClientPlaceSchema = z.object({
  id: z.number().int().positive(),
  kind: ClientPlaceKindSchema,
  /** « Maison », « Travail », ou le nom donné par le client. */
  name: z.string().min(1),
  label: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  landmark: z.string().nullable(),
});
export type ClientPlace = z.infer<typeof ClientPlaceSchema>;

export const ClientPlacesResponseSchema = z.object({ places: z.array(ClientPlaceSchema) });
export type ClientPlacesResponse = z.infer<typeof ClientPlacesResponseSchema>;

export const SaveClientPlaceRequestSchema = z.object({
  /** Présent : modifier ce lieu plutôt qu'en ajouter un. */
  id: z.number().int().positive().optional(),
  kind: ClientPlaceKindSchema,
  /** Obligatoire pour `other` ; ignoré pour Maison et Travail. */
  name: z.string().trim().max(40).optional(),
  label: z.string().trim().min(1).max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  landmark: z.string().trim().max(200).optional(),
});
export type SaveClientPlaceRequest = z.infer<typeof SaveClientPlaceRequestSchema>;

export const SaveClientPlaceResponseSchema = z.object({ place: ClientPlaceSchema });
export type SaveClientPlaceResponse = z.infer<typeof SaveClientPlaceResponseSchema>;

export const ClientPlacesErrors = [] as const;
export const SaveClientPlaceErrors = ['PLACES_LIMIT_REACHED', 'PLACE_NOT_FOUND'] as const;
export const DeleteClientPlaceErrors = ['PLACE_NOT_FOUND'] as const;

const HOME: ClientPlace = {
  id: 1,
  kind: 'home',
  name: 'Maison',
  label: 'Bonamoussadi, Douala',
  latitude: 4.0921,
  longitude: 9.7455,
  landmark: 'Portail bleu après la boulangerie',
};

export const clientPlacesResponseExample: ClientPlacesResponse = { places: [HOME] };
export const saveClientPlaceRequestExample: SaveClientPlaceRequest = {
  kind: 'home',
  label: 'Bonamoussadi, Douala',
  latitude: 4.0921,
  longitude: 9.7455,
  landmark: 'Portail bleu après la boulangerie',
};
export const saveClientPlaceResponseExample: SaveClientPlaceResponse = { place: HOME };
