# RIDE-FOLLOW — suivi en course après la simulation du 3 décembre 2026

Course simulée de bout en bout sur les deux émulateurs (course 8838, `settled`). Trois demandes du
maître d'ouvrage en la regardant : le client suit la moto avec retard ; la carte du chauffeur doit
tourner dans le sens de la marche ; le tracé ne doit montrer que ce qui reste à parcourir.

## 1. Cadence de course : 1 s (fait)

- Constat : le serveur relaie déjà chaque position au client dès réception (`onDriverPosition`,
  `services/realtime/src/tracking/broadcast.ts`) ; le retard du client est la cadence de relevé du
  chauffeur, 3 s en course (D85). Le retard de 7 s vu pendant la simulation venait de la
  simulation elle-même : positions à 150 m/s, rejetées par le contrôle de vitesse (38,9 m/s).
- Choix du maître d'ouvrage : 1 s en course. `LOCATION_CAPTURE_INTERVAL_RIDE_MS` passe à 1 000
  (toujours `BABANA_LOCATION_INTERVAL_RIDE_MS`). Hors course, 5 s / 15 s inchangés. Test
  `rideCadence.test.ts`, rouge puis vert.
- **Je propose D-suivant** : « En course, une position par seconde (au lieu de 3 s, D85) ; hors
  course inchangé. Le client suit la moto à une seconde près. » Coût : trois fois plus de messages
  en course seulement, quelques Ko par minute. La mesure batterie du pilote (D85) reste due, à
  cette cadence.

## 2. Tracé coupé derrière la moto (fait)

- `packages/maps/src/routeAhead.ts` : la moto est projetée sur le segment le plus proche ; il reste
  ce point puis la suite. Appliqué une seule fois, dans le `MapView` public du paquet, pour les
  trois fournisseurs, quand la carte porte exactement une moto (suivi client, course chauffeur).
- La clé du tracé (`MapRoute.key`) reste celle du tracé entier : sans elle, chaque raccourcissement
  passait pour un nouvel itinéraire et la carte du client se recadrait à chaque relevé.
- Tests `routeAhead.test.ts` (8), écrits avant le code. Vérification à l'écran : voir §4.
