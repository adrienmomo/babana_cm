import { z } from 'zod';

/**
 * Toute la configuration vient de variables d'environnement, validées au démarrage (L0-04,
 * spécification). `parseConfig` est une fonction pure -- testable sans toucher au vrai
 * `process.env` -- appelée avec effet de bord (message nommant la variable manquante, puis
 * `process.exit(1)`) uniquement depuis index.ts, le point d'entrée réel du service.
 */
const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  REDIS_URL: z.string().min(1, 'REDIS_URL est requis'),
  ODOO_INTERNAL_URL: z.string().min(1, 'ODOO_INTERNAL_URL est requis'),
  REALTIME_SHARED_SECRET: z.string().min(1, 'REALTIME_SHARED_SECRET est requis'),
  JWT_SECRET: z.string().min(1, 'JWT_SECRET est requis'),

  /** Délai maximal d'une tentative HTTP vers Odoo, `callOdoo` et `callOdooOnce` (D71,
   * amoa/01-architecture.md §9 terdecies) : au-delà, un silence devient un échec -- c'est ce qui
   * permet au réessai en mémoire de `callOdoo`, puis à la file persistante `odoo/outbox.ts`
   * (L3-12) derrière `callOdooOnce`, de prendre le relais. Un appel qui ne se termine jamais
   * n'atteint ni l'un ni l'autre : c'est exactement le défaut du figement J45 (`finally` jamais
   * atteint), une couche plus bas. Sur le chemin d'acceptation d'une course, cette valeur borne
   * le temps avant qu'une écriture soit considérée perdue et remise en file. 5000 ms, comme
   * `REALTIME_TIMEOUT_SECONDS` (services/realtime_client.py, le sens Odoo -> temps réel) et
   * `ROUTING_TIMEOUT_SECONDS`/`JWKS_FETCH_TIMEOUT_SECONDS` : pas une valeur choisie pour ce
   * correctif seul, la même déjà retenue pour tout appel sortant comparable de ce dépôt. */
  ODOO_CALL_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),

  // --- Seuils, rayon, délais (L3-02, L3-03, L3-04) ------------------------------------------
  //
  // PROVISOIRE au sens de D21 (amoa/05-prerequis-et-simulation.md) : ces valeurs métier
  // devraient vivre en base, via les réglages Odoo (L9-06), pas en variable d'environnement --
  // mais le service temps réel n'a et ne doit avoir aucun client PostgreSQL (invariant 1), et
  // aucun canal de lecture de configuration Odoo -> temps réel n'existe encore. Écart détaillé
  // et assumé dans amoa/questions/L3-02.md. Toutes les valeurs par défaut sont plausibles (D21),
  // pas arbitraires -- le rectangle englobant de Douala est repris tel quel de
  // services/odoo/addons/babana/data/babana_zone_default.xml plutôt que réinventé.

  /** Zone d'exploitation (L3-02, validation de plausibilité des positions). */
  OPERATIONAL_BOUNDS_MIN_LAT: z.coerce.number().default(3.95),
  OPERATIONAL_BOUNDS_MAX_LAT: z.coerce.number().default(4.15),
  OPERATIONAL_BOUNDS_MIN_LNG: z.coerce.number().default(9.60),
  OPERATIONAL_BOUNDS_MAX_LNG: z.coerce.number().default(9.85),

  /** Durée de vie d'une position en Redis -- "de l'ordre de la minute" (L3-02). */
  POSITION_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  /** Précision au-delà de laquelle une position ne situe plus personne (L3-02). 150 m jusqu'au
   * 13 décembre ; depuis, la position combinée (Wi-Fi, antennes, GPS) compte dès la première, à
   * quelques centaines de mètres près : le chauffeur est trouvable sans attendre les satellites
   * (maître d'ouvrage). La distance d'une course garde son propre seuil
   * (`ACCUMULATION_MAX_ACCURACY_METERS`). */
  POSITION_MAX_ACCURACY_METERS: z.coerce.number().positive().default(5_000),
  /** Tolérance d'horloge avant de rejeter une position "dans le futur" (L3-02). */
  POSITION_MAX_TIMESTAMP_FUTURE_MS: z.coerce.number().int().nonnegative().default(5_000),
  /** Au-delà, une position est "trop ancienne" (L3-02). */
  POSITION_MAX_TIMESTAMP_AGE_MS: z.coerce.number().int().positive().default(30_000),
  /** ~140 km/h : au-delà, un déplacement implicite est un artefact GPS, pas une moto (L3-02). */
  POSITION_MAX_IMPLIED_SPEED_MPS: z.coerce.number().positive().default(38.9),

  /** Rayon des chauffeurs proches montrés au client (L3-03) : celui d'une demande sans rayon (ce
   * que l'app Client envoie depuis le 15 novembre), et le plafond d'une demande qui en porte un.
   * 8 km par décision du maître d'ouvrage du 8 décembre (3 km le 15 novembre, 5 km avant). */
  NEARBY_MAX_RADIUS_METERS: z.coerce.number().positive().default(8_000),

  /** Élargissement du rayon (L3-08), quand aucun chauffeur ne reste après exclusion des
   * refusants sur cette course -- ou qu'aucun n'était disponible dans le rayon initial. Palier
   * ajouté à chaque tentative, jusqu'au plafond ci-dessous. */
  NEARBY_EXPAND_RADIUS_STEP_METERS: z.coerce.number().positive().default(2_000),
  /** Plafond de l'élargissement (L3-08) -- au-delà, plus personne : `nearby.drivers` renvoie une
   * liste vide, que L6-08 traduit en `NO_DRIVER_AVAILABLE`. Distinct de
   * `NEARBY_MAX_RADIUS_METERS` : celui-ci borne une demande normale (C2b, anti-balayage), celui-là
   * ne s'applique qu'une fois les candidats les plus proches épuisés. Vérifié au niveau du schéma
   * ci-dessous (`.refine`) : l'élargissement doit avoir un rayon de départ strictement inférieur
   * à son propre plafond, sinon il n'élargit jamais rien. */
  NEARBY_EXPAND_MAX_RADIUS_METERS: z.coerce.number().positive().default(15_000),

  /** Période de grâce avant sortie du pool sur déconnexion réseau (L3-04). */
  AVAILABILITY_DISCONNECT_GRACE_SECONDS: z.coerce.number().int().positive().default(45),

  /** Marge du filet de sécurité Redis (L3-06) : une réservation dure le délai d'acceptation de
   * SA proposition plus cette marge, pour expirer toujours APRÈS le minuteur JS qui doit trancher
   * en premier (proposal/timeout.ts) -- sans quoi une proposition expirerait sans que personne
   * n'émette ride.rejected/proposal.expired. Le filet survit à un redémarrage du service ; le
   * minuteur, non. Valeur technique, donc ici ; le délai d'acceptation lui-même est une valeur
   * métier et n'est PAS une variable de ce service (18 novembre) : Odoo le transmet avec chaque
   * proposition (`babana.proposal_window_seconds`, L9-06). */
  RESERVATION_TTL_MARGIN_SECONDS: z.coerce.number().int().positive().default(30),

  /** Fréquence de diffusion des mises à jour nearby.drivers pendant un abonnement actif (L3-05). */
  NEARBY_BROADCAST_INTERVAL_SECONDS: z.coerce.number().positive().default(5),
  /** Limitation de débit sur nearby.subscribe (L3-05, C2b -- empêche l'échantillonnage rapide de
   * la flotte) : au plus ce nombre d'abonnements par fenêtre glissante, par utilisateur. */
  NEARBY_RATE_LIMIT_MAX_SUBSCRIPTIONS: z.coerce.number().int().positive().default(10),
  NEARBY_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().positive().default(60),

  /** Fenêtre pendant laquelle l'endpoint interne de réservation (L3-17, `/internal/reservations`)
   * rejoue la réponse d'un appel déjà traité plutôt que de le recalculer -- doit dépasser le
   * budget de rejeu d'Odoo sur conflit de sérialisation PostgreSQL (D25,
   * `odoo.service.model.retrying`, MAX_TRIES_ON_CONCURRENCY_FAILURE avec temporisation aléatoire
   * croissante) : c'est le piège central de L3-17, un appel sortant non idempotent dans une
   * transaction rejouable. Valeur volontairement large, pas ajustée au plus juste. */
  RESERVATION_IDEMPOTENCY_TTL_SECONDS: z.coerce.number().int().positive().default(60),

  /** Période de réconciliation des marqueurs d'engagement contre Odoo (L3-17) : le marqueur
   * n'expire jamais tout seul (D26) -- un seul échec le laisserait en place pour toujours sans
   * cette réconciliation périodique, qui aligne les marqueurs de Redis sur les courses réellement
   * actives dans Odoo (source de vérité, D27) et journalise l'écart constaté à chaque passage. */
  ENGAGEMENT_RECONCILE_INTERVAL_SECONDS: z.coerce.number().int().positive().default(20),

  /** Fréquence de diffusion de driver.position pendant un suivi actif (L3-09) -- délibérément
   * plus faible que la fréquence d'ingestion (position.update, côté app chauffeur, de l'ordre de
   * quelques secondes) : diffuser à la même cadence que l'ingestion saturerait un forfait de
   * données compté (CLAUDE.md, "terminaux d'entrée de gamme") pour un gain de précision que
   * l'œil ne distingue pas entre deux points si proches dans le temps. */
  TRACKING_BROADCAST_INTERVAL_SECONDS: z.coerce.number().positive().default(10),

  /** Durée de conservation du dernier tracé partagé par le chauffeur et du fait « sur place »
   * (`tracking/route.ts`) : ce qu'on rejoue à un client qui s'abonne tard. Une course n'a pas de
   * durée prévisible (même raisonnement que l'engagement, sans TTL) -- celle-ci borne seulement la
   * vie d'une clé orpheline si la fin de course n'a jamais nettoyé. */
  RIDE_ROUTE_TTL_SECONDS: z.coerce.number().int().positive().default(6 * 3600),

  /** Vitesse moyenne retenue pour l'ETA d'approche (L3-09) -- PROVISOIRE au sens de D21 : aucun
   * service de routage n'est accessible depuis le service temps réel (D3, aucune dépendance
   * externe hors Redis/Odoo), l'ETA est donc une distance à vol d'oiseau convertie par une
   * vitesse plausible de moto en circulation urbaine à Douala, pas un temps de trajet routier
   * (même honnêteté que L3-03 pour la distance affichée à la découverte : "présentée comme une
   * proximité, pas comme un temps d'arrivée précis"). É8 : ni Google ni Mapbox ne calculent
   * d'itinéraire deux-roues au Cameroun -- même contrainte que L10-03, non calibrée non plus ici.
   */
  TRACKING_AVERAGE_SPEED_MPS: z.coerce.number().positive().default(8.3),

  /** Durée pendant laquelle un profil chauffeur en cache (L3-16, redis/driver-profiles.ts) est
   * servi sans rafraîchissement -- "durée de vie courte" (spécification). PROVISOIRE au sens de
   * D21, même écart que les valeurs de L3-02/L3-03/L3-04 : ce paramètre devrait vivre en base
   * (L3-15, canal de configuration Odoo -> temps réel), qui n'existe pas encore. Passé ce délai,
   * une entrée est rafraîchie à la prochaine lecture ; un profil jamais lu n'a pas d'entrée du
   * tout (D30 : c'est nearby/projection.ts qui traduit son absence en champs à `null`, jamais ce
   * paramètre). */
  DRIVER_PROFILE_CACHE_TTL_SECONDS: z.coerce.number().positive().default(30),

  /** Partage de trajet (L8-03), critère d'acceptation 6 : "un jeton partagé publiquement ne doit
   * pas devenir un point de charge". Fenêtre glissante en mémoire, par jeton -- même patron que
   * NEARBY_RATE_LIMIT_* (nearby/handler.ts), pas un second mécanisme à inventer. */
  SHARE_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(30),
  SHARE_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().positive().default(60),
  /** Cadence d'actualisation de la page publique -- même ordre de grandeur que
   * TRACKING_BROADCAST_INTERVAL_SECONDS (L3-09), pas plus fréquent : un visiteur public sur un
   * forfait de données compté n'a pas besoin d'une fraîcheur supérieure à celle du client lui-même. */
  SHARE_POLL_INTERVAL_SECONDS: z.coerce.number().positive().default(10),

  /** Accumulation distance / durée / tracé d'une course (L3-10). PROVISOIRE au sens de D21, même
   * écart que les valeurs de L3-02/L3-03/L3-04 (amoa/questions/L3-02.md) : devraient vivre en base
   * (L3-15), qui n'existe pas encore. Valeurs plausibles, pas arbitraires. */
  /** En dessous, un déplacement depuis le dernier point retenu est du bruit GPS à l'arrêt : ni
   * accumulé, ni avancé (critère 1 -- une moto à l'arrêt n'accumule pas de distance). */
  ACCUMULATION_MIN_SEGMENT_METERS: z.coerce.number().positive().default(5),
  /** Tolérance de colinéarité de la simplification du tracé au fil de l'eau (critère 3 --
   * « conserve la forme ») : un sommet dont la distance perpendiculaire est en dessous est un
   * point de ligne droite redondant, remplacé plutôt qu'empilé. */
  ACCUMULATION_SIMPLIFY_TOLERANCE_METERS: z.coerce.number().positive().default(8),
  /** Plafond dur du nombre de sommets du tracé -- au-delà, la queue se grossit plutôt que
   * d'empiler des milliers de points (L3-10 : « éviter de stocker des milliers de points »). */
  ACCUMULATION_MAX_TRACK_POINTS: z.coerce.number().int().positive().default(500),
  /** Au-delà, une position acceptée (le chauffeur reste trouvable) n'entre ni dans la distance ni
   * dans le tracé d'une course (13 décembre) : la distance mesurée peut changer le prix final
   * (L4-15), un point à 800 m près la gonflerait. Le seuil de positions d'avant le 13 décembre. */
  ACCUMULATION_MAX_ACCURACY_METERS: z.coerce.number().positive().default(150),
  /** Filet de sécurité : une accumulation sans nouvelle position depuis ce délai expire -- une
   * course orpheline (notification de fin perdue, service tué avant `clear_engagement`) ne fuit
   * pas indéfiniment. Volontairement plus long que n'importe quelle course plausible. */
  ACCUMULATION_TTL_SECONDS: z.coerce.number().int().positive().default(21_600),
  /** RIDE-CHECK (20 décembre) : en deçà, la moto n'a pas bougé (bruit du GPS à l'arrêt). Les
   * seuils métier -- durée d'arrêt, détour, délai de réponse -- viennent d'Odoo avec `ride.started`. */
  RIDE_CHECK_STATIONARY_RADIUS_METERS: z.coerce.number().positive().default(50),

  /** Cadence du battement de cœur WebSocket (L3-20, ws/liveness.ts) -- détecte une connexion à
   * moitié fermée (le cas courant sur un réseau mobile), symétrique de la surveillance par
   * abonnement côté application. Une connexion qui n'a pas répondu à un ping avant le battement
   * suivant est terminée. Valeur volontairement plus large que les cadences de diffusion
   * (NEARBY_BROADCAST_INTERVAL_SECONDS, TRACKING_BROADCAST_INTERVAL_SECONDS) : ce n'est pas un
   * flux applicatif à surveiller finement, seulement un filet contre un registre qui grossirait
   * indéfiniment vers des connexions mortes. */
  WS_HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().positive().default(30),

  /** File d'attente persistante des appels sortants vers Odoo (L3-12) : un refus dont l'appel
   * `driver-rejected` échoue durablement laissait jusqu'ici une course bloquée en `proposed`
   * pour toujours (amoa/questions/L3-17.md §1) -- cette file ferme ce trou. Cadence à laquelle
   * le passage périodique reprend les entrées dont l'échéance de rejeu est atteinte ; `enqueue`
   * tente en plus un envoi immédiat (voir odoo/outbox.ts), ce passage est donc un filet, pas le
   * chemin nominal de latence. */
  OUTBOX_POLL_INTERVAL_SECONDS: z.coerce.number().positive().default(5),
  /** Temporisation croissante entre deux tentatives d'une même entrée (doublée à chaque échec,
   * plafonnée par OUTBOX_MAX_DELAY_MS) -- même principe que `callOdoo` (L0-04), mais persistant
   * à travers un redémarrage puisque porté par la file Redis, pas par un `setTimeout` en
   * mémoire. */
  OUTBOX_BASE_DELAY_MS: z.coerce.number().int().positive().default(1_000),
  OUTBOX_MAX_DELAY_MS: z.coerce.number().int().positive().default(60_000),
  /** Seuils d'alerte (spécification L3-12, critère 5) : au-delà, la file elle-même grossit sans
   * se vider (Odoo durablement injoignable), ou une entrée précise échoue trop souvent pour être
   * un incident passager -- les deux se journalisent, jamais en silence (même principe que
   * `driver/reconcile.ts`, qui répare ET dénonce). */
  OUTBOX_ALERT_QUEUE_SIZE_THRESHOLD: z.coerce.number().int().positive().default(20),
  OUTBOX_ALERT_ATTEMPTS_THRESHOLD: z.coerce.number().int().positive().default(5),
}).refine((config) => config.NEARBY_EXPAND_MAX_RADIUS_METERS > config.NEARBY_MAX_RADIUS_METERS, {
  // Sans cette marge, l'élargissement (L3-08) partirait déjà à son propre plafond et ne
  // produirait jamais un second palier -- un client dont les 5 chauffeurs refusent reviendrait
  // toujours sur NO_DRIVER_AVAILABLE sans qu'aucun rayon plus large n'ait été essayé.
  message:
    'NEARBY_EXPAND_MAX_RADIUS_METERS doit être strictement supérieur à NEARBY_MAX_RADIUS_METERS (L3-08, sinon l’élargissement n’élargit rien)',
  path: ['NEARBY_EXPAND_MAX_RADIUS_METERS'],
});

export type Config = z.infer<typeof ConfigSchema>;

export class ConfigError extends Error {}

/**
 * Lève une ConfigError dont le message nomme précisément chaque variable manquante ou invalide
 * (critère d'acceptation 3 de L0-04) -- jamais un échec silencieux ou générique.
 */
export function parseConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(racine)'} : ${issue.message}`)
      .join('\n');
    throw new ConfigError(
      `Configuration invalide, le service refuse de démarrer :\n${details}`
    );
  }
  return result.data;
}
