/**
 * Configuration de l'export web (D22, L6-18). Webpack résout `config.web.ts` avant `config.ts`
 * (`resolve.extensions`, webpack.config.js) : c'est ici, et jamais dans un écran, que vit la
 * différence de plateforme pour l'adresse de l'API (même règle que `location.web.ts`).
 *
 * **Même origine, aucun CORS (D46, 29 août).** Caddy sert le bundle et proxifie `/api/*` et
 * `/rt/*` sous le même domaine (`infra/caddy/Caddyfile`). Les appels partent donc en relatif
 * vers l'origine qui a servi la page — pas de préflight, pas d'en-tête CORS sur une API à jeton
 * porteur. Le blocage `OPTIONS /api/v1/quote → 401` rencontré en vérification
 * (`amoa/questions/L6-18-cors-api-web-quote.md`) venait d'un banc d'essai à deux origines ;
 * servi sous une seule, il ne peut plus se produire.
 *
 * `process.env.*` reste prioritaire (inliné au build par `babel-plugin-transform-inline-
 * environment-variables`) : une prévisualisation qui pointerait explicitement ailleurs
 * (`staging.babana.cm`) garde la main. Sinon, l'origine courante.
 */
const runtimeOrigin =
  typeof window !== 'undefined' && window.location ? window.location.origin : '';

export const API_BASE_URL = process.env.BABANA_API_URL || runtimeOrigin;

export const REALTIME_WS_URL =
  process.env.BABANA_REALTIME_WS_URL ||
  (runtimeOrigin ? `${runtimeOrigin.replace(/^http/, 'ws')}/rt/ws` : '');

export const GOOGLE_MAPS_API_KEY = process.env.BABANA_GOOGLE_MAPS_API_KEY || '';

/**
 * Recherche de lieu (`searchPlace`, L6-01) : inchangée par rapport au natif — `mock-maps` en
 * développement (port hôte direct, CORS ouvert, `services/mocks/maps/src/index.js`), l'API
 * Google réelle en production. Ce n'est pas une API à jeton, D46 ne s'y applique pas.
 */
export const MAPS_SEARCH_URL = process.env.BABANA_MAPS_SEARCH_URL || undefined;

/**
 * Géocodage inverse (`reverseGeocode`, libellé « vers <repère> » du point désigné) : même règle que
 * `MAPS_SEARCH_URL` (D43) -- `mock-maps` en développement, la Geocoding API de Google en production,
 * jamais un repli implicite.
 */
export const MAPS_GEOCODE_URL = process.env.BABANA_MAPS_GEOCODE_URL || undefined;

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
 * Taille maximale de la photo de profil envoyée (13 décembre), après réduction à la prise sur le
 * téléphone. Bien en dessous du plafond serveur (`babana.document_max_upload_bytes`, 10 Mio) : sur
 * un réseau mobile camerounais, plus la photo est légère, plus l'envoi aboutit. Paramétrable
 * (invariant 5).
 */
export const PROFILE_PHOTO_MAX_BYTES = Number(process.env.BABANA_PROFILE_PHOTO_MAX_BYTES) || 2 * 1024 * 1024;

/**
 * Paramètres (SETTINGS, 20 décembre) : pages publiques ouvertes depuis l'app -- politique de
 * confidentialité et conditions d'utilisation. Absentes, leurs lignes n'apparaissent pas (D43 :
 * aucune adresse par défaut). `make client` pose celles de babana.dev.
 */
export const PRIVACY_URL = process.env.BABANA_PRIVACY_URL || undefined;
export const TERMS_URL = process.env.BABANA_TERMS_URL || undefined;

/** L'export web n'a pas de numéro de binaire : il dit « web » (la version d'un APK n'y a pas de sens). */
export const APP_VERSION_NAME = process.env.BABANA_VERSION_NAME || 'web';
export const APP_VERSION_CODE = process.env.BABANA_VERSION_CODE || undefined;
