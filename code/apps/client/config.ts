/**
 * Configuration lue depuis l'environnement de build, jamais codée en dur dans un écran
 * (invariant 5 ; critère d'acceptation 7 de L0-03). `babel-plugin-transform-inline-environment-
 * variables` (babel.config.js) substitue `process.env.X` par sa valeur au moment du bundle --
 * ces valeurs sont donc figées à la construction, pas lues sur l'appareil au démarrage.
 *
 * Développement : `make client` pose déjà `BABANA_API_URL=https://api.localhost` /
 * `BABANA_REALTIME_WS_URL=wss://api.localhost/rt/ws` (Makefile -- même variable BABANA_DOMAIN
 * que le reste de la pile, voir infra/env/.env.example, L0-06). Un lancement direct de `npm run
 * start -w @babana/client`, hors du Makefile, doit les poser lui-même.
 *
 * Aucun repli vers le domaine de production depuis D61 (amoa/questions/REPONSES-2026-09-14.md
 * §3) -- ce fichier portait jusqu'au 14 septembre `|| 'https://api.babana.cm'` : un binaire
 * construit sans ces variables parlait alors quand même à la vraie production, sans qu'aucun
 * contrôle ne le signale (même repli plausible que D43 a déjà fermé pour BABANA_MAPS_SEARCH_URL
 * ci-dessous -- une adresse juste se croit, une adresse absente se voit). Absente, la
 * construction échoue ici, bruyamment, plutôt que de deviner un serveur.
 */
function requireServerAddress(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(
      `babana: ${name} n'est pas configurée -- aucune adresse de serveur ne retombe sur une ` +
        'valeur par défaut (invariant 5, D61). La poser explicitement au build (make client la ' +
        'pose déjà vers https://api.localhost en développement).'
    );
  }
  return value;
}

export const API_BASE_URL = requireServerAddress(process.env.BABANA_API_URL, 'BABANA_API_URL');
export const REALTIME_WS_URL = requireServerAddress(
  process.env.BABANA_REALTIME_WS_URL,
  'BABANA_REALTIME_WS_URL'
);

/**
 * Clé Google Maps pour les appels REST du paquet @babana/maps (Places, Geocoding, L6-01) --
 * distincte du réglage de build natif qui affiche la carte elle-même (AndroidManifest.xml /
 * Info.plist, hors de ce fichier). Injectée ici (L6-00, critère d'acceptation 7 :
 * `configureMapsProvider` appelé une fois au démarrage, à un endroit unique et nommé --
 * `src/bootstrap.ts`) plutôt que lue directement dans `@babana/maps`, qui est prébuilt et ne
 * passe pas par ce mécanisme d'inlining (voir `providers/google/config.ts`).
 */
export const GOOGLE_MAPS_API_KEY = process.env.BABANA_GOOGLE_MAPS_API_KEY || '';

/**
 * Adresse de la recherche de lieu REST (`searchPlace`, L6-01) -- même mécanisme que
 * `GOOGLE_ROUTING_URL` côté Odoo (`services/odoo/addons/babana/services/routing.py`) : une seule
 * variable d'environnement, aucune branche sur l'environnement dans le code (D19,
 * `amoa/questions/C-01R.md` §2). `undefined` fait désormais échouer `searchPlace` bruyamment au
 * premier appel (D43, `amoa/questions/REPONSES-2026-08-28.md` §4) -- `@babana/maps` ne retombe
 * plus silencieusement sur l'adresse Google réelle si la variable est absente. La production doit
 * donc la poser explicitement (à l'adresse Google réelle), au même titre que le développement la
 * pose vers `mock-maps` (`infra/env/.env.example`, port hôte exposé directement,
 * `infra/compose.dev.yaml`, pas besoin de Caddy).
 */
export const MAPS_SEARCH_URL = process.env.BABANA_MAPS_SEARCH_URL || undefined;

/**
 * Géocodage inverse (`reverseGeocode`, libellé « vers <repère> » du point désigné) : même règle que
 * `MAPS_SEARCH_URL` (D43) -- `mock-maps` en développement, la Geocoding API de Google en production,
 * jamais un repli implicite.
 */
export const MAPS_GEOCODE_URL = process.env.BABANA_MAPS_GEOCODE_URL || undefined;

/**
 * Adresse des tuiles de la carte OpenStreetMap native (`https://.../{z}/{x}/{y}.png`) -- même
 * réglage que l'app Chauffeur (`apps/driver/config.ts`). Absente, la carte native est celle de
 * Google (clé de build requise). Sans effet sur l'export web, qui garde sa carte Google
 * (`activeProvider.web.ts`). `make client` / `make client-app` posent la valeur de développement.
 */
export const MAP_TILE_URL = process.env.BABANA_MAP_TILE_URL || undefined;

/**
 * Crédit exigé par la licence du fournisseur de tuiles (affiché en bas de la carte), requis dès
 * que `BABANA_MAP_TILE_URL` est posée : `@babana/maps` refuse une adresse de tuiles sans crédit
 * (D43, aucun texte par défaut qui citerait le mauvais fournisseur). `make driver` / `make client`
 * posent celui d'OpenStreetMap avec l'adresse de développement.
 */
export const MAP_TILE_ATTRIBUTION = process.env.BABANA_MAP_TILE_ATTRIBUTION || undefined;

/**
 * Recherche de lieu et géocodage inverse sur les données OpenStreetMap (service au format Photon,
 * `https://photon.komoot.io` par exemple) : posée, elle remplace Google pour ces deux appels
 * (version 3, 6 décembre : OpenStreetMap seul). Absente, `BABANA_MAPS_SEARCH_URL` /
 * `BABANA_MAPS_GEOCODE_URL` (Google ou mock-maps) restent en vigueur. Aucune valeur par défaut (D43).
 */
export const OSM_PLACES_URL = process.env.BABANA_OSM_PLACES_URL || undefined;

/**
 * Point vers lequel la recherche OpenStreetMap rapproche ses résultats : la ville servie, Douala
 * (même point que le centrage par défaut des cartes). Sans lui, « marché central » remonte d'abord
 * ceux d'autres villes. Une donnée géographique, pas un réglage métier.
 */
export const PLACES_BIAS = { latitude: 4.0511, longitude: 9.7679 };

/**
 * Service de routage (format OSRM), même réglage que l'app Chauffeur (`apps/driver/config.ts`) :
 * ici seulement pour poser les motos sur la route (`ROAD_SNAP_METERS`). Absent : les motos restent
 * à leur position brute. `make client` pose la valeur de développement (D43).
 */
export const ROUTING_URL = process.env.BABANA_ROUTING_URL || undefined;

/**
 * Distance (m) sous laquelle une moto affichée est posée sur la route la plus proche et tournée
 * parallèlement à elle (`@babana/maps`, `roadSnap.ts`, 4 décembre) ; au-delà, sa position GPS
 * brute. Un affichage, pas une règle métier. Au-dessus de l'imprécision d'un GPS d'entrée de gamme
 * en ville, en deçà de la profondeur d'une cour : une moto garée loin de la rue n'y est pas tirée.
 */
export const ROAD_SNAP_METERS = Number(process.env.BABANA_ROAD_SNAP_METERS) || 30;

/**
 * Garde des cartes (18 décembre, `@babana/maps`) -- un confort d'affichage et de forfait, jamais une
 * règle métier. Tuiles OpenStreetMap gardées par la carte : 30 jours (la politique d'usage des
 * tuiles OpenStreetMap demande au moins 7), 1 500 tuiles au plus (environ 35 Mo, un quartier et ses
 * trajets habituels sur un téléphone d'entrée de gamme). Réponses de recherche de lieu et de
 * géocodage inverse gardées en mémoire : 24 h, 200 au plus.
 */
export const MAP_TILE_CACHE_DAYS = Number(process.env.BABANA_MAP_TILE_CACHE_DAYS) || 30;
export const MAP_TILE_CACHE_MAX_TILES = Number(process.env.BABANA_MAP_TILE_CACHE_MAX_TILES) || 1500;
export const PLACES_CACHE_TTL_MINUTES = Number(process.env.BABANA_PLACES_CACHE_TTL_MINUTES) || 1440;
export const PLACES_CACHE_MAX_ENTRIES = Number(process.env.BABANA_PLACES_CACHE_MAX_ENTRIES) || 200;

/**
 * Taille maximale de la photo de profil envoyée (13 décembre), après réduction à la prise sur le
 * téléphone. Bien en dessous du plafond serveur (`babana.document_max_upload_bytes`, 10 Mio) : sur
 * un réseau mobile camerounais, plus la photo est légère, plus l'envoi aboutit. Paramétrable
 * (invariant 5).
 */
export const PROFILE_PHOTO_MAX_BYTES = Number(process.env.BABANA_PROFILE_PHOTO_MAX_BYTES) || 2 * 1024 * 1024;

/**
 * Âge maximal d'une position déjà connue du téléphone, reprise telle quelle au lieu d'en attendre
 * une nouvelle (13 décembre) : une position d'il y a une minute situe encore le client, et le
 * client n'attend pas. Paramétrable (invariant 5).
 */
export const LOCATION_MAX_AGE_MS = Number(process.env.BABANA_LOCATION_MAX_AGE_MS) || 60_000;

/**
 * Paramètres (SETTINGS, 20 décembre) : pages publiques ouvertes depuis l'app -- politique de
 * confidentialité et conditions d'utilisation. Absentes, leurs lignes n'apparaissent pas (D43 :
 * aucune adresse par défaut). `make client` pose celles de babana.dev.
 */
export const PRIVACY_URL = process.env.BABANA_PRIVACY_URL || undefined;
export const TERMS_URL = process.env.BABANA_TERMS_URL || undefined;

/** Version du binaire, posée au build comme celle de Gradle ; absente en développement. */
export const APP_VERSION_NAME = process.env.BABANA_VERSION_NAME || undefined;
export const APP_VERSION_CODE = process.env.BABANA_VERSION_CODE || undefined;
