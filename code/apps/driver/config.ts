/**
 * Configuration lue depuis l'environnement de build, jamais codée en dur dans un écran
 * (invariant 5 ; critère d'acceptation 7 de L0-03). `babel-plugin-transform-inline-environment-
 * variables` (babel.config.js) substitue `process.env.X` par sa valeur au moment du bundle --
 * ces valeurs sont donc figées à la construction, pas lues sur l'appareil au démarrage.
 *
 * Développement : `make driver` pose déjà `BABANA_API_URL=https://api.localhost` /
 * `BABANA_REALTIME_WS_URL=wss://api.localhost/rt/ws` (Makefile -- même variable BABANA_DOMAIN
 * que le reste de la pile, voir infra/env/.env.example, L0-06). Un lancement direct de `npm run
 * start -w @babana/driver`, hors du Makefile, doit les poser lui-même.
 *
 * Aucun repli vers le domaine de production depuis D61 (amoa/questions/REPONSES-2026-09-14.md
 * §3) -- ce fichier portait jusqu'au 14 septembre `|| 'https://api.babana.cm'` : un binaire
 * construit sans ces variables parlait alors quand même à la vraie production, sans qu'aucun
 * contrôle ne le signale (même repli plausible que D43 a déjà fermé pour BABANA_MAPS_SEARCH_URL
 * côté Client -- une adresse juste se croit, une adresse absente se voit). Absente, la
 * construction échoue ici, bruyamment, plutôt que de deviner un serveur.
 */
function requireServerAddress(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(
      `babana: ${name} n'est pas configurée -- aucune adresse de serveur ne retombe sur une ` +
        'valeur par défaut (invariant 5, D61). La poser explicitement au build (make driver la ' +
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
 * même rôle que côté Client, voir apps/client/config.ts. Injectée par `src/bootstrap.ts`
 * (L6-00, critère d'acceptation 7).
 */
export const GOOGLE_MAPS_API_KEY = process.env.BABANA_GOOGLE_MAPS_API_KEY || '';

/**
 * Adresse des tuiles de la carte OpenStreetMap de l'app Chauffeur (`https://.../{z}/{x}/{y}.png`).
 * Absente, la carte reste celle de Google -- ce n'est pas un repli vers un serveur public choisi
 * à la place de l'exploitant (D43) : `make driver` pose la valeur de développement, un build de
 * production pose le fournisseur de tuiles retenu. La recherche de lieu reste celle de Google
 * (clé ci-dessus).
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
 * Service de routage (format OSRM) qui calcule l'itinéraire du chauffeur vers le client puis vers
 * la destination (`fetchRoute`, @babana/maps). Absent : la carte reste sans tracé -- jamais un
 * serveur public choisi à la place de l'exploitant (D43). `make driver` pose la valeur de
 * développement (serveur de démonstration public, usage léger seulement) ; la production pose le
 * service retenu. É8 : modèle voiture, la durée affichée est indicative.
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
 * Rayon (mètres) sous lequel le bouton « Sur place » apparaît. Un confort d'affichage, pas une règle
 * métier : le serveur ne conditionne rien à cette proximité. Assez large pour absorber l'imprécision
 * d'un GPS de terminal d'entrée de gamme (quelques dizaines de mètres), assez étroit pour ne pas
 * proposer « Sur place » au bout de la rue.
 */
export const ARRIVAL_RADIUS_METERS = Number(process.env.BABANA_ARRIVAL_RADIUS_METERS) || 150;

/** Délai avant de redemander un itinéraire qui a échoué (service de routage injoignable). */
export const ROUTE_RETRY_COOLDOWN_MS = Number(process.env.BABANA_ROUTE_RETRY_COOLDOWN_MS) || 15_000;

/** Écart (m) au tracé au-delà duquel l'itinéraire est recalculé depuis la position du chauffeur --
 * au-dessus de l'imprécision d'un GPS d'entrée de gamme, pour ne pas recalculer à chaque relevé. */
export const ROUTE_DEVIATION_METERS = Number(process.env.BABANA_ROUTE_DEVIATION_METERS) || 80;

/** Âge (ms) au-delà duquel l'itinéraire est recalculé même sans écart : distance et durée
 * restantes à jour, chez le chauffeur comme chez le client (qui reçoit le même tracé). */
export const ROUTE_REFRESH_MS = Number(process.env.BABANA_ROUTE_REFRESH_MS) || 120_000;

/**
 * Capture GPS (L6-05) -- tout paramétrable (invariant 5), rien codé en dur dans `location/*.ts`.
 * Un mauvais réglage au pilote se corrige en changeant une valeur ici et en reconstruisant
 * l'APK, jamais en réécrivant la logique de capture elle-même -- voir `location/adaptive.ts`
 * pour ce que chaque valeur contrôle, et `docs/measurements/` (L6-17, à venir) pour ce que le
 * pilote en aura mesuré.
 *
 * **Valeurs par défaut plausibles, jamais calibrées sur un vrai terminal** (aucun banc mobile
 * dans cet environnement, voir amoa/questions/L6-05.md) -- exactement la même réserve que L2-05
 * (itinéraire de référence) ou L3-10 (simplification de tracé) : à ajuster une fois les mesures
 * de L6-17 disponibles, pas avant.
 */

/** Hors ligne : aucune capture (voir location/adaptive.ts -- pas une valeur ici, un état à part). */

/**
 * **3 s en course, 5 s en mouvement, 15 s immobile** (décisions du 14 novembre : 2 s partout le
 * matin, 3 s le soir, puis la cadence adaptative des grandes apps du même type). Le client qui
 * suit sa course voit la moto bouger toutes les 3 s ; un chauffeur qui attend, l'essentiel de sa
 * journée, n'use plus sa batterie ni son forfait au même rythme. Une position par envoi, app à
 * l'écran ou non (service de premier plan, `location/background.ts`), sur un abonnement GPS
 * continu (`location/watcher.ts`).
 *
 * Toute valeur reste nettement sous la durée de vie d'une position côté serveur
 * (`POSITION_TTL_SECONDS`, 60 s) : au-delà, un chauffeur immobile sortirait du vivier entre deux
 * relevés -- `test/config/position-freshness.test.ts` le vérifie pour l'immobilité.
 */
/**
 * Au-delà, l'accueil dit « Position imprécise » (13 décembre) : la position des services Google
 * (Wi-Fi, antennes) avant que le GPS ne capte les satellites. Un simple avertissement -- la
 * position compte, rien n'est bloqué (maître d'ouvrage). Le seuil de distance d'une course côté
 * serveur (`ACCUMULATION_MAX_ACCURACY_METERS`). Paramétrable (invariant 5).
 */
export const POSITION_IMPRECISE_METERS = Number(process.env.BABANA_POSITION_IMPRECISE_METERS) || 150;

/** En ligne, immobile -- la position sert l'affectation au plus proche et la carte d'accueil. */
export const LOCATION_CAPTURE_INTERVAL_IDLE_MS = Number(process.env.BABANA_LOCATION_INTERVAL_IDLE_MS) || 15_000;
/** En ligne, en mouvement -- ce que les clients voient sur la carte d'accueil (nearby.drivers). */
export const LOCATION_CAPTURE_INTERVAL_MOVING_MS = Number(process.env.BABANA_LOCATION_INTERVAL_MOVING_MS) || 5_000;
/** En course -- c'est la donnée que L3-10 accumule en distance/tracé, et ce que le client suit en
 * direct (driver.position). 1 s depuis le 3 décembre (3 s avant, D85) : le serveur relaie chaque
 * position aussitôt, cette cadence est donc le retard du client sur la moto. */
export const LOCATION_CAPTURE_INTERVAL_RIDE_MS = Number(process.env.BABANA_LOCATION_INTERVAL_RIDE_MS) || 1_000;

/** La dernière position lue est gardée sur le téléphone au plus une fois par cet intervalle (11
 * décembre, `location/lastPosition.ts`) -- l'accueil rouvre dessus ; jamais envoyée. */
export const LAST_POSITION_SAVE_INTERVAL_MS = Number(process.env.BABANA_LAST_POSITION_SAVE_INTERVAL_MS) || 30_000;

/** En dessous de cette vitesse instantanée (m/s), un chauffeur en ligne (hors course) est
 * considéré immobile -- ~1 m/s, la marche, pas la moto à l'arrêt moteur tournant. */
export const LOCATION_IDLE_SPEED_THRESHOLD_MPS = Number(process.env.BABANA_LOCATION_IDLE_SPEED_THRESHOLD_MPS) || 1.0;
/** Déplacement cumulé, sur la fenêtre ci-dessous, en dessous duquel un chauffeur en ligne est
 * considéré immobile même sans vitesse instantanée fiable (GPS bruité à l'arrêt). L'immobilité se
 * détecte sur la vitesse ET le déplacement cumulé (spécification L6-05), jamais un compteur seul. */
export const LOCATION_IDLE_DISPLACEMENT_THRESHOLD_METERS = Number(process.env.BABANA_LOCATION_IDLE_DISPLACEMENT_THRESHOLD_METERS) || 40;
/** Fenêtre glissante sur laquelle le déplacement cumulé ci-dessus est évalué. */
export const LOCATION_IDLE_DETECTION_WINDOW_MS = Number(process.env.BABANA_LOCATION_IDLE_DETECTION_WINDOW_MS) || 120_000;

/** Messagerie de course (`components/RideChat.tsx`, `docs/ride-chat.md`) : le chauffeur n'écrit
 * qu'à l'arrêt. Un relevé l'autorise si sa vitesse (m/s) est sous ce seuil -- un relevé sans
 * vitesse ne l'autorise jamais. */
export const CHAT_STOP_MAX_SPEED_MPS = Number(process.env.BABANA_CHAT_STOP_MAX_SPEED_MPS) || 0.5;
/** ... et si sa précision (m) ne dépasse pas celle-ci. */
export const CHAT_STOP_MAX_ACCURACY_METERS = Number(process.env.BABANA_CHAT_STOP_MAX_ACCURACY_METERS) || 50;
/** Sans nouveau relevé depuis ce délai, la saisie se reverrouille. */
export const CHAT_STOP_FIX_MAX_AGE_MS = Number(process.env.BABANA_CHAT_STOP_FIX_MAX_AGE_MS) || 12_000;

/** Agrégation avant envoi (spécification L6-05, critère 3) : le tampon est vidé dès qu'il atteint
 * cette taille... 1 depuis le 14 novembre : chaque relevé part seul, aussitôt capté -- « une
 * position à chaque relevé », pas cinq d'un coup. Une valeur plus grande
 * réactive l'agrégation (moins d'envois, même tracé). */
export const LOCATION_BATCH_SIZE = Number(process.env.BABANA_LOCATION_BATCH_SIZE) || 1;
/** ...ou après ce délai depuis le premier point en attente, même si le tampon n'est pas plein --
 * pour qu'un point capté juste avant un changement d'état (ex. passage en course) ne reste pas
 * en attente indéfiniment derrière une cadence redevenue lente. */
export const LOCATION_BATCH_MAX_WAIT_MS = Number(process.env.BABANA_LOCATION_BATCH_MAX_WAIT_MS) || 45_000;

/**
 * Repli (spécification L6-05, "le mode le plus économe") : quand vrai, un chauffeur en ligne mais
 * pas en course ne capture plus qu'au rythme ci-dessous (au lieu de la distinction immobile/en
 * mouvement) -- on perd la fraîcheur du géo-index hors course, on garde la flotte. Atteignable par
 * un changement de valeur (ce booléen), jamais par un développement -- c'est tout le sens de ce
 * réglage (amoa/questions/REPONSES-2026-09-02.md §4).
 */
export const LOCATION_DEGRADED_MODE = process.env.BABANA_LOCATION_DEGRADED_MODE === 'true';
/** Cadence unique appliquée en mode dégradé, hors course. Très espacée par construction. */
export const LOCATION_DEGRADED_ONLINE_INTERVAL_MS = Number(process.env.BABANA_LOCATION_DEGRADED_ONLINE_INTERVAL_MS) || 300_000;

/**
 * Cadence de réaffichage de la notification persistante de capture (`location/background.ts`),
 * indépendante de la capture elle-même : c'est elle qui fait vieillir le « il y a N min » quand
 * plus aucune position ne part -- le diagnostic d'une capture calée (précision du 3 septembre,
 * `amoa/questions/REPONSES-2026-09-03.md` §2). Une minute par défaut, la granularité du message.
 */
export const LOCATION_NOTIFICATION_REFRESH_MS = Number(process.env.BABANA_LOCATION_NOTIFICATION_REFRESH_MS) || 60_000;

/**
 * Taille maximale d'une photo de document après compression, avant téléversement (L6-15,
 * critère d'acceptation 2). Bien en dessous du plafond serveur (`babana.document_max_upload_bytes`,
 * 10 Mio) : sur un réseau mobile camerounais, plus la photo est légère, plus l'envoi aboutit.
 * Paramétrable (invariant 5), jamais codé en dur dans l'écran d'inscription.
 */
export const ONBOARDING_MAX_DOCUMENT_BYTES = Number(process.env.BABANA_ONBOARDING_MAX_DOCUMENT_BYTES) || 4 * 1024 * 1024;

/**
 * Copie locale du trajet (L4-16) : au plus ce nombre de points gardés sur le téléphone pour une
 * course -- un garde-fou mémoire et stockage, pas une règle : le serveur filtre et plafonne de
 * son côté (`babana.track_max_points`). Au-delà, les plus récents remplacent le dernier.
 */
export const RIDE_TRACE_MAX_POINTS = Number(process.env.BABANA_RIDE_TRACE_MAX_POINTS) || 5000;
/** Écrire la copie locale sur le stockage tous les N points, plutôt qu'à chaque relevé (batterie,
 * L6-17) -- une app tuée perd au plus ces derniers points, que le service temps réel a reçus. */
export const RIDE_TRACE_PERSIST_EVERY = Number(process.env.BABANA_RIDE_TRACE_PERSIST_EVERY) || 6;

/**
 * Numéro appelé par « Appeler le 117 » du centre de sécurité (28 novembre) : la police au
 * Cameroun. Un réglage plutôt qu'une constante d'écran (invariant 5), pour un autre pays ou une
 * ligne d'urgence propre à l'exploitant.
 */
export const POLICE_PHONE_NUMBER = process.env.BABANA_POLICE_PHONE_NUMBER || '117';

/**
 * Durée maximale d'un enregistrement audio du centre de sécurité (28 novembre) : au-delà, il
 * s'arrête de lui-même et part au back-office. Dix minutes font environ 2,4 Mo en AAC 32 kbit/s.
 */
export const AUDIO_RECORDING_MAX_MS = Number(process.env.BABANA_AUDIO_RECORDING_MAX_MS) || 10 * 60_000;

/**
 * Paramètres (SETTINGS, 20 décembre) : pages publiques ouvertes dans l'app -- politique de
 * confidentialité et conditions d'utilisation. Absentes, leurs lignes n'apparaissent pas (D43 :
 * aucune adresse par défaut). `make driver` pose celles de babana.dev.
 */
export const PRIVACY_URL = process.env.BABANA_PRIVACY_URL || undefined;
export const TERMS_URL = process.env.BABANA_TERMS_URL || undefined;

/** Version du binaire, posée au build comme celle de Gradle ; absente en développement. */
export const APP_VERSION_NAME = process.env.BABANA_VERSION_NAME || undefined;
export const APP_VERSION_CODE = process.env.BABANA_VERSION_CODE || undefined;
