# Événements temps réel — WebSocket

Documentation lisible du contrat C-02. Source de vérité : le code TypeScript de
`packages/contracts/src/realtime/` (D16, D17) — importé à l'identique par `apps/client`,
`apps/driver` et `services/realtime`. Un message mal formé devient une erreur de compilation,
pas un bug d'intégration découvert en recette.

---

## Enveloppe commune

Tout message, dans les deux sens, a la forme :

```json
{
  "type": "position.update",
  "id": "3b2e6a3e-9f1a-4b7d-8c3e-1a2b3c4d5e6f",
  "emittedAt": "2026-08-10T07:00:00+01:00",
  "payload": { "...": "spécifique au type" }
}
```

- **`type`** — nom stable, discriminant du message (`z.discriminatedUnion`). Un seul émetteur
  possible par nom (voir plus bas).
- **`id`** — UUID, généré par l'émetteur. Sert à l'idempotence côté réception : un message
  rejoué après reconnexion (même `id`) ne doit produire ses effets qu'une seule fois. Le
  récepteur tient une fenêtre de déduplication par connexion (taille exacte laissée à
  l'implémentation de L3-*, pas figée par ce contrat).
- **`emittedAt`** — horodatage d'émission, ISO 8601 avec fuseau. Sert à la règle « position trop
  ancienne » ci-dessous. **Côté app, toujours à l'heure du serveur, jamais à celle du téléphone**
  (30 octobre) : le client temps réel apprend l'écart entre les deux horloges des messages reçus,
  tous datés par le serveur, et date ce qu'il envoie avec (`serverNow()`,
  `packages/api-client/src/realtime/connection.ts`). Les `capturedAt` d'un lot de positions aussi.
  Un téléphone qui a des heures d'écart reste ainsi dans le pool, et une position retenue hors
  connexion puis envoyée à la reconnexion garde sa date réelle — donc reste reconnaissable comme
  ancienne. Avant le premier message reçu, l'heure du téléphone sert telle quelle.

`packages/contracts/src/realtime/envelope.ts` expose `envelopeSchema(type, payloadSchema)`, une
fabrique utilisée par chaque message plutôt que de redéclarer ces trois champs partout.

---

## Convention de fichiers

La spécification C-02 ne prévoit que deux fichiers directionnels (`client-to-server.ts`,
`server-to-client.ts`), pas quatre — alors que la spécification décrit quatre familles
(Chauffeur→serveur, Client→serveur, Serveur→chauffeur, Serveur→client). Choix d'implémentation
retenu (structure de fichiers, ne justifie pas un arrêt) : **« client » désigne l'application,
pas le rôle passager**. `client-to-server.ts` regroupe donc tout message reçu par le serveur, de
n'importe quelle application ; `server-to-client.ts` regroupe tout message émis par le serveur,
vers n'importe quelle application. Chaque message documente son émetteur ou son destinataire
réel en commentaire au-dessus de son schéma.

---

## Messages reçus par le serveur (`client-to-server.ts`)

| Message | Émetteur | Payload | Rôle |
|---|---|---|---|
| `position.update` | Chauffeur | `{ latitude, longitude, accuracyMeters, speedMetersPerSecond, headingDegrees, precedingSamples }` | Position GPS la plus récente, plus -- optionnellement -- les relevés accumulés avant elle (`precedingSamples`, défaut `[]`, L6-05) |
| `availability.set` | Chauffeur | `{ online }` | Bascule en ligne / hors ligne (D7) |
| `proposal.accept` | Chauffeur | `{ rideId }` | Transition `proposed → assigned` |
| `proposal.reject` | Chauffeur | `{ rideId, reason? }` | Transition `proposed → rejected` |
| `nearby.subscribe` | Client | `{ position, radiusMeters?, excludeDriverIds }` | S'abonne à `nearby.drivers` |
| `nearby.unsubscribe` | Client | `{}` | Se désabonne |
| `route.share` | Chauffeur | `{ rideId, phase, points, distanceMeters, durationSeconds }` | Partage le tracé affiché sur la carte du chauffeur. Aucune écriture Odoo ; ignoré si l'émetteur n'est pas le chauffeur engagé sur `rideId` |
| `chat.send` | Chauffeur ou client de la course | `{ rideId, code }` | Message rapide (`QuickMessageCode`, préfixe `driver_`/`client_` conforme au rôle). Aucune écriture Odoo, jamais mis en file, jamais rejoué |
| `ride.track` | Client | `{ rideId }` | S'abonne au suivi d'une course affectée ou en cours |
| `ride.check.answer` | Client de la course | `{ rideId, safe }` | Réponse à `ride.check` (20 décembre) : `safe` vrai « Tout va bien », faux « J'ai besoin d'aide » (l'app alerte alors par `POST /rides/{id}/incidents`). Dans les deux cas l'alerte automatique n'a plus lieu. Ignoré pour qui n'est pas le client de la course |
| `session.resync` | Client ou chauffeur | `{ lastKnownRideId }` | Voir « Politique de reconnexion » |

`radiusMeters` de `nearby.subscribe` est facultatif depuis le 15 novembre : l'app Client ne
l'envoie plus, et le serveur applique son rayon, `NEARBY_MAX_RADIUS_METERS` (8 km par défaut depuis
le 8 décembre ; 3 km du 15 novembre, 5 km avant). Un rayon envoyé reste borné par cette même valeur, et à 50 km dans le schéma — un garde-fou
anti-abus au niveau du contrat. Au plus 5 chauffeurs, anonymes (D80).

`excludeDriverIds` (défaut `[]`, L3-08, 24 août) porte les chauffeurs déjà refusés sur la course
en cours, au sens où le client les a déjà vus refuser via un `ride.rejected` précédent — pas une
décision de l'app, seulement le rappel d'un fait que le serveur lui a lui-même appris. Le serveur
les exclut de `nearby.drivers` et, si plus aucun candidat ne reste dans le rayon demandé, élargit
le rayon par paliers (`nearby/expand.ts`) jusqu'à un plafond configurable avant de renvoyer une
liste vide — que L6-08 traduit en `NO_DRIVER_AVAILABLE`.

Depuis que la course part au chauffeur le plus proche choisi par le serveur (`POST /rides/{id}/dispatch`),
`nearby.drivers` ne sert plus qu'à l'affichage : l'app Client en montre des points anonymes et leur
nombre, sans prénom ni liste à choisir, et n'envoie plus que `excludeDriverIds: []`. Le serveur
écarte lui-même les chauffeurs déjà sollicités pour une course (`services/dispatch.py`).

`precedingSamples` (L6-05, `apps/driver/src/location/`) porte des `PositionSample` complets
(mêmes champs que le point le plus récent, plus `capturedAt` individuel — un lot couvre plusieurs
instants, contrairement à `emittedAt` de l'enveloppe qui est l'heure d'ENVOI du lot). Forme
additive : un message à un seul point (`precedingSamples: []`) reste valide sans rien changer au
comportement antérieur à L6-05 — chaque appelant existant continue de fonctionner tel quel. Le
service temps réel (`tracking/ingest.ts::ingestPosition`) traite `[...precedingSamples, pointLePlusRécent]`
dans l'ordre chronologique, chaque point passant la même validation de plausibilité (L3-02) que
s'il était arrivé seul.

Depuis le 14 novembre (D85), l'app Chauffeur envoie un point toutes les 3 s en course (5 s en mouvement, 15 s à l'arrêt), chacun seul :
`precedingSamples` est vide par défaut. Le champ reste au contrat — `BABANA_LOCATION_BATCH_SIZE`
au-dessus de 1 réactive l'agrégation sans rien changer côté serveur.

## Messages émis par le serveur (`server-to-client.ts`)

| Message | Destinataire | Payload | Rôle |
|---|---|---|---|
| `proposal.new` | Chauffeur | `{ thirdParty?, rideId, origin, destination, amount, distanceMeters, distanceToOriginMeters, expiresAt, pickupNote }` | Nouvelle proposition — `pickupNote` = repère laissé par le client (`null` sinon) ; `distanceToOriginMeters` = distance à vide jusqu'au client, Haversine, `null` si position illisible (D51) |
| `proposal.expired` | Chauffeur | `{ rideId }` | Délai d'acceptation dépassé |
| `proposal.accepted` | Chauffeur | `{ rideId, clientPhoneNumber, thirdParty? }` | Pour un tiers, `thirdParty` vaut `true` et `clientPhoneNumber` vaut `null`. Même indication à la reprise dans `activeProposal` et `activeRide`. Les coordonnées se lisent par HTTP après affectation. Son `proposal.accept` a été résolu en sa faveur (transition `proposed → assigned`) — symétrique de `ride.assigned` (D49) ; `clientPhoneNumber` : numéro du client, même discipline que `licensePlate` (D42) |
| `ride.cancelled` | Chauffeur et/ou client, selon `cancelledBy` (L4-12) | `{ rideId, cancelledBy, reason? }` | La course a été annulée |
| `nearby.drivers` | Client | `{ drivers: { position, distanceMeters }[] }` (max 5, anonymes) | Réponse à `nearby.subscribe`, puis mises à jour |
| `nearby.subscribe.ack` | Client | `{ accepted: true, broadcastIntervalMs }` ou `{ accepted: false, retryAfterMs }` | Accusé de réception de `nearby.subscribe` — `broadcastIntervalMs` = cadence réelle de `nearby.drivers` (D50) |
| `ride.track.ack` | Client | `{ broadcastIntervalMs }` | Accusé de réception de `ride.track` — cadence du minuteur de `driver.position` (D50) : la cadence **minimale**, chaque position acceptée part aussi aussitôt (14 novembre) |
| `ride.proposed` | Client | `{ rideId, driverId, proposalExpiresAt }` | Le chauffeur choisi a été réservé (redondant pour l'appareil qui a fait la demande, gardé pour un second appareil du même client — `amoa/questions/REPONSES-2026-08-28.md` §1) |
| `ride.assigned` | Client | `{ rideId, driverId, firstName, lastName?, photoUrl, motorcycleClass, licensePlate, phoneNumber }` | Le chauffeur a accepté. `lastName` (15 novembre) : nom complet montré au client ; `photoUrl` : dernière photo de profil validée, URL signée à durée limitée |
| `ride.rejected` | Client | `{ rideId, driverId, reason }` | Le chauffeur a refusé ou le délai a expiré -- le serveur sollicite déjà le suivant le plus proche, le client n'a rien à choisir |
| `ride.unmatched` | Client | `{ rideId }` | Plus aucun chauffeur à solliciter (vivier épuisé ou `babana.dispatch_max_attempts` atteint) : la course reste `rejected`, le client choisit « Réessayer » (`POST /rides/{id}/dispatch`) ou « Annuler ». Au commit d'Odoo (D32) |
| `driver.position` | Client | `{ rideId, position, etaSeconds }` | Suivi pendant une course affectée ou en cours — envoyé dès qu'une position du chauffeur est acceptée (14 novembre), et au rythme du minuteur |
| `ride.route` | Client | `{ rideId, phase, points, distanceMeters, durationSeconds }` | Le tracé calculé par le chauffeur (`route.share`), rediffusé à l'identique — `approach` vers le client, `transit` vers la destination. Rejoué à `ride.track` |
| `driver.arrived` | Client et chauffeur | `{ rideId, arrivedAt, noShowGraceSeconds }` | Le chauffeur a déclaré « Sur place » (`POST /rides/{id}/arrived`, écrit dans Odoo, poussé au commit). Les deux apps comptent l'attente depuis `arrivedAt` ; « client absent » permis après `noShowGraceSeconds`. Rejoué à `ride.track` |
| `chat.message` | L'autre participant | `{ rideId, code, from }` | Message rapide relayé (`chat.send`) — un code prédéfini, jamais du texte libre |
| `ride.started` | Client | `{ rideId }` | Transition `→ in_progress` |
| `ride.check` | Client | `{ rideId, reason, question, answerWithinSeconds }` | « Tout va bien ? » (20 décembre) : arrêt prolongé (`long_stop`) ou détour (`detour`) vus sur les positions du chauffeur, aux seuils d'Odoo (`babana.ride_check_*`, reçus avec `/internal/rides/started`). Une fois par motif et par course. Sans `ride.check.answer` dans `answerWithinSeconds`, la file sortante appelle `POST /api/internal/rides/{id}/ride-check-alert` : un incident « … client sans réponse » pour l'agence, un seul par motif |
| `ride.completed` | Client | `{ rideId, distanceMeters, durationSeconds, measured, amount, breakdown }` | Transition `→ completed` — `distanceMeters` / `durationSeconds` à `null` quand `measured` est faux (course terminée sans accumulation temps réel, L3-10 / `amoa/questions/L6-13.md`) |
| `session.synced` | Client ou chauffeur | `{ activeRideId, activeRideState, activeRide?, clientRide?, clientPendingRide?, activeProposal, rideStateKnown, driverOnline, serverTime }` | Voir « Politique de reconnexion ». `clientRide` (14 novembre) : pour un client dont la course est affectée ou en cours, ses deux points (avec libellé) et la carte du chauffeur -- l'app relancée rouvre le suivi. `clientPendingRide` (7 décembre) : pour un client dont la course cherche encore un chauffeur (`requested`, `proposed`, `rejected`), ses points, ses arrêts, le montant annoncé et l'heure de commande -- l'app relancée rouvre l'attente, sans relancer la recherche d'elle-même |
| `session.replaced` | Chauffeur | `{}` | 15 novembre : son compte vient de se connecter sur un autre téléphone ; la connexion se ferme ensuite (code 4409). L'app oublie sa session sans passer hors ligne |

`ride.cancelled` a un seul émetteur (le serveur) mais deux destinataires possibles selon qui est
concerné par la course — le critère d'acceptation 1 de C-02 porte sur l'émetteur, pas sur le
nombre de destinataires ; il n'exige pas deux noms de message distincts pour un même événement
poussé à deux connexions différentes.

`cancelledBy` (L4-12, `amoa/questions/REPONSES-2026-08-28.md` §2) décide QUI reçoit le message,
jamais celui qui vient de décider (il le sait déjà) : un client qui annule prévient le chauffeur
affecté (s'il y en a un), un chauffeur prévient le client, un superviseur prévient les deux.
`babana_ride_state.py::action_cancel` connaît `actor_role` (son premier argument) et calcule ce
destinataire lui-même, avant d'appeler `realtime_client.notify_ride_cancelled` — le service temps
réel ne fait que pousser à qui on lui dit de pousser, il ne redérive pas cette règle.

`ride.rejected` porte `driverId` et `reason` (`'driver_rejected' | 'driver_timeout'`) depuis le
23 août (L6-08, `amoa/questions/L3-07.md`) — absents de la première rédaction, alors que L3-07
(critère 2) promettait déjà au client « un motif distinct de l'expiration » sans le lui donner.
`driverId` permet à L6-08 d'écarter précisément ce chauffeur de la liste réaffichée ; `reason`
permet de ne pas confondre un chauffeur qui refuse explicitement d'un chauffeur qui ne répond
pas, deux situations que le client ne vit pas de la même façon.

`ride.assigned` porte `firstName`, `photoUrl`, `motorcycleClass` et **`licensePlate`** depuis le
25 août (D41, `amoa/questions/REPONSES-2026-08-25.md` §2) — de quoi reconnaître la moto qui
arrive. `licensePlate` est délibérément absent de tout ce qui précède l'affectation
(`nearby.drivers` ci-dessus, schéma inchangé) : la flotte ne doit pas être balayable par un
client qui ne fait que regarder (C2b). C'est le choix qui fait basculer la sensibilité de la
même donnée — ce client-là a choisi ce chauffeur-là, et il attend au bord d'une route de Douala,
où une plaque se reconnaît mieux qu'un visage sous un casque. Les cinq champs sont nullables,
même raison que `NearbyDriver` (D30) : un profil qu'Odoo n'a pas fini de synchroniser ne doit
jamais retarder l'envoi de `ride.assigned` lui-même.

**`phoneNumber` (D42, 27 août — arbitrée le 27, portée le 2 septembre, `amoa/questions/
REPONSES-2026-09-02.md` §1)** : le numéro du chauffeur, symétrique de `clientPhoneNumber` sur
`proposal.accepted` ci-dessus. Même discipline que `licensePlate` : révélé à l'affectation,
**effacé à la fin de course des deux côtés** — une donnée personnelle exposée sans qu'on décide
quand elle cesse de l'être reste exposée par défaut. Côté client, l'effacement est structurel :
`AssignedDriverInfo` (`apps/client/src/navigation/types.ts`) ne voyage que sur la route
`Tracking`, et `navigation.replace('RideSummary', ...)` fait disparaître ces paramètres de la
pile — `RideSummary` ne reçoit jamais `phoneNumber`. Côté chauffeur, même mécanique :
`clientPhoneNumber` voyage jusqu'à `ActiveRide` (`DriverParamList`) et disparaît au
`navigation.reset` vers `Settlement`.

`ride.completed` porte `breakdown` (même `FareBreakdown` que `POST /quote`, C-01) depuis le
25 août — le résumé de fin est ce qu'un client relira en cas de litige, il doit être ce que le
serveur a écrit, pas seulement le montant total. `distanceMeters` / `durationSeconds` sont
**`null`** — jamais 0, jamais une valeur plausible — quand `measured` est faux : la course s'est
terminée sans que le service temps réel n'ait accumulé de trajet (L3-10 absente ou injoignable).
Une absence assumée plutôt qu'un chiffre faux (D30, D43, J24 — `amoa/questions/L6-13.md`) : le
résumé affiche alors « non relevé », et l'écart de distance de L4-04 n'est pas calculé.

`driver.position` (L3-09) diffuse `position` en **précision réelle** — l'arrondi de C2b
(`nearby.drivers`) ne s'applique qu'à la découverte, jamais au suivi d'une course affectée : le
client a le droit de savoir où est le chauffeur qui vient le chercher. `etaSeconds` est une
distance à vol d'oiseau jusqu'au point de prise en charge, convertie par une vitesse moyenne
configurable — pas un temps de trajet routier (aucun service de routage accessible depuis le
service temps réel, D3), même honnêteté que la distance affichée par `nearby.drivers`. Diffusé
tant que le client est réellement abonné à une course qui est la sienne — réévalué à **chaque**
diffusion, pas seulement à l'abonnement : un client jamais affecté, ou dont la course vient de se
terminer, ne reçoit rien.

`nearby.drivers` réutilise exactement le schéma `NearbyDriver`
(`packages/contracts/src/http/driver.ts`) : `.strict()`, une seule définition de la règle « un
chauffeur proche n'est qu'un point anonyme » (critère d'acceptation 3). **Depuis le 22 octobre**
(le serveur choisit le chauffeur, le client ne choisit plus), un chauffeur proche n'est plus
qu'une position arrondie et une distance : ni identifiant, ni prénom, ni photo, ni note, ni gamme
de moto. Le client ne connaît son chauffeur qu'à l'affectation (`ride.assigned`). `GET /drivers/nearby` (C-01) en partageait la forme avant d'être
retiré du contrat, jamais implémenté — `nearby.drivers` est désormais le seul chemin de découverte
des chauffeurs proches (`amoa/questions/C-01R.md` §1). Position arrondie à 4 décimales (~11 m à
l'équateur), constante `NEARBY_POSITION_PRECISION_DECIMALS` dans
`packages/contracts/src/http/common.ts`.

`nearby.subscribe.ack` (23 août — amoa/questions/REPONSES-2026-08-23.md §2) répond à **chaque**
`nearby.subscribe`, accepté ou refusé pour limitation de débit. Avant ce message, un abonnement
refusé ne produisait rien : un client qui insistait sur « Réessayer » pouvait cesser d'être servi
sans qu'aucun élément ne le lui dise. Un refus porte toujours `retryAfterMs` — un refus sans délai
serait inexploitable côté client.

**Cadence portée par l'accusé (D50, 31 août — amoa/questions/REPONSES-2026-08-31.md §2).** Un
accusé accepté (`nearby.subscribe.ack` avec `accepted: true`, et `ride.track.ack` pour le suivi)
porte `broadcastIntervalMs` : la cadence réelle de la diffusion périodique qui va suivre. L'app
ne tient plus de copie locale de `NEARBY_BROADCAST_INTERVAL_SECONDS` /
`TRACKING_BROADCAST_INTERVAL_SECONDS` pour sa surveillance de silence (L3-20) — elle apprend du
serveur à partir de quand le silence est anormal. Deux copies d'une même valeur sans mécanisme
pour les tenir d'accord finissent par diverger en silence (D23). L'accusé est réémis à chaque
réabonnement, y compris après reconnexion : la cadence relue est toujours la valeur courante.

---

## Politique de reconnexion

**Reconnexion avec délai croissant et gigue aléatoire.** L'application ne retente pas
immédiatement après une coupure — un délai croissant (par exemple exponentiel, plafonné) évite
que toute la flotte se reconnecte à la même seconde après une coupure réseau généralisée ; une
gigue aléatoire ajoutée à ce délai désynchronise les tentatives entre appareils. Les valeurs
exactes (délai initial, facteur de croissance, plafond, amplitude de la gigue) sont un paramètre
d'implémentation de `apps/*` (L6-*), pas du contrat — elles ne changent pas la forme des
messages.

**Resynchronisation complète, jamais un différentiel.** À la reconnexion, le client (ou le
chauffeur) envoie `session.resync` avec `lastKnownRideId` — la dernière course qu'il croit
suivre, ou `null`. Le serveur répond par `session.synced`, un instantané complet de l'état
courant (`activeRideId`, `activeRideState`, `activeProposal`, `rideStateKnown`, `driverOnline`,
`serverTime`),
jamais une liste de changements depuis la dernière position connue. Un différentiel suppose que
le client sait exactement ce qu'il a manqué ; après une coupure de durée inconnue, cette
hypothèse est justement celle qui ne tient pas.

**Odoo injoignable pendant la resynchronisation.** Odoo est seul juge de l'état d'une course
(D27). S'il ne répond pas, le serveur ne se tait plus (avant : aucun `session.synced`, ce qui
privait le chauffeur d'une proposition connue localement) : la réponse part avec
`rideStateKnown: false`, `activeRideId` / `activeRideState` à `null` **faute d'information** — pas
parce que l'absence est confirmée — et `activeProposal` porte la proposition vivante lue en Redis
si elle existe. L'app garde son état de course courant tant que `rideStateKnown` est `false`
(L7-04, 6 septembre — `amoa/questions/REPONSES-2026-09-06.md` §4).

**Disponibilité du chauffeur (`driverOnline`, 22 octobre).** Un chauffeur déconnecté au-delà de
`AVAILABILITY_DISCONNECT_GRACE_SECONDS` est mis hors ligne par le service temps réel. À la
reconnexion, `session.synced` porte la disponibilité appliquée (lue en Redis, donc connue même
quand Odoo ne répond pas) et l'app Chauffeur s'y aligne : bascule « Hors ligne », capture GPS
arrêtée. Une app relancée alors que le serveur la tient encore en ligne reprend la capture.
`null` pour un client.

**File locale et rejeu à l'identique.** Les actions émises hors connexion (`proposal.accept`,
`ride.track`, `position.update`, etc.) sont mises en file sur l'appareil et rejouées à la
reconnexion, dans l'ordre, **avec leur `id` d'origine** — pas un nouvel identifiant généré au
moment du rejeu. C'est ce qui permet au serveur de les traiter avec sa déduplication normale par
`id` plutôt que d'avoir besoin d'un protocole de rejeu séparé.

**Position trop ancienne : ignorée, pas rejouée.** Le serveur compare `emittedAt` à l'heure de
réception. Au-delà d'un seuil (valeur métier configurable côté service temps réel, invariant 5 —
non figée par ce contrat), un message `position.update` est silencieusement ignoré : rejouer une
position vieille de plusieurs minutes ferait apparaître un chauffeur à un endroit qu'il a
déjà quitté, ce qui est pire que ne pas savoir où il est. Les autres types de messages (actions
métier comme `proposal.accept`) n'ont pas cette règle — une acceptation vieille de trente
secondes reste une acceptation valable, sous réserve des préconditions habituelles de la
transition (proposition non expirée, etc., voir `ride-state-machine.md`).

---

## Vérifié par `test/realtime.test.ts`

- Critère d'acceptation 1 : aucun nom de message commun entre `ClientToServerMessageSchema` et
  `ServerToClientMessageSchema` ; aucun nom dupliqué au sein d'une même direction.
- Critère d'acceptation 2 : présent dans cette section (politique de reconnexion écrite,
  y compris le comportement de la file d'attente).
- Critère d'acceptation 3 : `nearby.drivers` rejette un champ en trop et plafonne à 5 chauffeurs.
- Critère d'acceptation 4 : `apps/client`, `apps/driver` et `services/realtime` n'existent pas
  encore ce soir (L0-03, L0-04, hors de ce lot pour les apps) — non vérifiable avant leur
  création. À couvrir par une règle de lint quand ces paquets existeront (L0-03/L0-04), pour
  qu'aucun de ces trois paquets ne redéclare ses propres types de message.
