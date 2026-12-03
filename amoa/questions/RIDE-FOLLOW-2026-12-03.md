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

## 3. Carte du chauffeur orientée dans le sens de la marche (code fait, écran non vu)

- `MapViewProps.followHeading` : cap déduit des centres successifs ; la carte tourne de -cap, et
  revient au nord hors course. Passé par l'accueil chauffeur quand une course est en cours.
  Remplace, pour ce seul cas, « la carte ne tourne jamais » (demande du 28 novembre).
- Google natif : `animateCamera({ center, heading })`, gestes de rotation toujours désactivés.
- Leaflet : greffon **leaflet-rotate 0.2.8** (choix du maître d'ouvrage, dépendance nouvelle),
  chargé après Leaflet depuis unpkg avec empreinte SRI. 0.2.8 plutôt que 0.6.2 : six versions
  publiées en novembre 2026, aucune n'a de recul. Rotation par le code seulement (ni geste, ni
  bouton, ni boussole). Le greffon garde les icônes droites : la moto tourne de son cap plus
  celui de la carte.
- Tests : `osmRotate.test.ts` (5) et 3 cas dans `MapView.test.tsx`, écrits avant le code.
- **Écran non vu.** La deuxième course simulée n'a pas pu être acceptée : l'horloge de la VM
  Docker retarde de ~110 s sur l'hôte et les émulateurs, et chaque proposition arrive déjà
  expirée côté serveur (« Le délai de réponse est dépassé » dès l'affichage). Courses 8839 à 8842
  `rejected` ; le chauffeur a perdu des points de priorité (109 → 104) et a été mis hors ligne
  par un glissement d'acceptation tombé sur le curseur « en ligne ».

## 4. À vérifier à l'écran

Après remise à l'heure de la VM Docker : une course à vitesse réaliste (≤ 38,9 m/s, sinon les
positions sont rejetées), pour voir ensemble la cadence d'une seconde, le tracé coupé derrière la
moto des deux côtés, et la rotation de la carte du chauffeur.

## Écart à examiner (non traité)

Une proposition expire immédiatement quand l'horloge du serveur et celle du téléphone divergent
de ~2 min, alors que le compte à rebours de l'app corrige déjà l'écart (`serverOffsetFrom`). Si
c'est le serveur qui compare une heure fournie par le téléphone, un téléphone mal réglé ne
pourrait jamais accepter une course. À vérifier dans le chemin `proposal.seen` / expiration.

## 5. Deuxième course simulée : bloquée, enquête en cours (3 décembre, après-midi)

Horloge de la VM Docker remise à l'heure (`hwclock -s`, accord du maître d'ouvrage) : Odoo,
temps réel et émulateurs alignés. Les propositions arrivent pourtant toujours expirées.

- **Mesuré** : course 8844 proposée à 11:42:41 (base), rejetée à 11:42:56, soit la fenêtre de 15 s
  exactement. Captures de l'écran chauffeur chaque seconde : la carte de proposition n'apparaît
  qu'à 15 s, déjà « Le délai de réponse est dépassé ». Le serveur est à l'heure ; c'est
  l'affichage chez le chauffeur qui arrive 15 s trop tard.
- **Écarté** : fil JavaScript de l'app chauffeur bloqué (aller-retour débogueur 3 à 15 ms) ;
  Odoo lent (10 ms) ; interface en animation continue (vidage d'écran en 2 s). La cadence d'une
  seconde et la rotation ne s'exécutent pas hors course.
- **Non établi** : si `proposal.new` arrive tard par le WebSocket, ou arrive à temps mais n'ouvre
  pas la carte (`openProposal` ignore une proposition quand le flux n'est pas `idle`). Le journal
  du service temps réel est illisible par `docker logs` (octets NUL) ; la lecture directe du
  fichier dans la VM a été refusée par la garde de session.
- La course 8838 (11:19, avant la relance des apps sur le nouveau code) avait été acceptée. Les
  changements du jour restent donc suspects tant que la cause n'est pas trouvée.

## Constats annexes (non traités)

- **Décalage d'horloge figé** : l'app chauffeur mesure l'écart avec l'heure du serveur à la
  connexion et ne le remesure pas. Après la remise à l'heure de la VM, toutes ses positions étaient
  datées de ~110 s dans le passé et rejetées (aucune clé `babana:driver:position`, chauffeur hors
  du pool) jusqu'au redémarrage de l'app. Un téléphone dont l'horloge se recale en cours de
  service perdrait ses courses sans rien afficher.
- **Outbox bloquée** : 326 entrées `driver-rejected` vieilles de quatre jours, réessayées chaque
  minute (1 649 tentatives chacune), sur des courses qu'Odoo ne connaît plus (404). Probablement
  issues d'une suite de tests sur une autre base. Une 404 ne devrait sans doute pas être réessayée
  indéfiniment.
- **Carte du chauffeur après une proposition expirée** : elle reste cadrée sur la proposition
  jusqu'à un appui sur « recentrer ».
- **Glissement d'acceptation sur une proposition expirée** : tombe sur le curseur « en ligne » et
  met le chauffeur hors ligne. Effet de l'automatisation, mais un chauffeur pressé peut le faire.
- Le chauffeur de démonstration (711) a perdu 5 points de priorité (109 → 104) ; un selfie
  approuvé a été créé à la main pour lever `SELFIE_REQUIRED`.
