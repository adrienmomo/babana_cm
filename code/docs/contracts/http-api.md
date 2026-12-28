# API mobile ↔ Odoo — HTTP v1

Documentation lisible du contrat C-01. La source de vérité est le code TypeScript de
`packages/contracts/src/http/` — ce document en est la projection humaine (D17). En cas de
divergence entre ce fichier et le code, le code a raison ; ouvrir une correction ici.

Schémas JSON pour les contrôleurs Odoo (Python) : générés par `npm run build` dans
`packages/contracts/dist/json-schema/`, un fichier `<endpoint>.request.json` et
`<endpoint>.response.json` par endpoint, plus `errors.json` pour le catalogue.

---

## Conventions générales

**Préfixe** : `/api/v1`, figé (voir « Versionnement » ci-dessous).

**Authentification** : en-tête `Authorization: Bearer <accessToken>` sur tous les endpoints
**sauf** `POST /auth/google`, `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh` et `POST /auth/logout` — ces routes
s'authentifient par ce que porte le corps de la requête (`idToken`, code OTP ou `refreshToken`
selon le cas), pas par l'en-tête. Un `accessToken` déjà expiré est précisément ce qui amène un
client à appeler `/auth/refresh` ; l'exiger valide sur cette route la rendrait inutilisable au
moment où elle sert (écart relevé en implémentant L1-02, `amoa/questions/L1-02.md`).

**Format** : JSON en requête et en réponse, `Content-Type: application/json` — sauf
`POST /driver/documents` (L1-05), en `multipart/form-data` (voir sa section).

**Idempotence** (L4-03, critère d'acceptation 6) : en-tête `Idempotency-Key`, optionnel, sur
tout endpoint mutant. Un appel rejoué avec la même clé renvoie la réponse du premier appel sans
réappliquer la transition — seules les transitions réellement appliquées sont mises en cache
côté serveur (`babana.idempotency.record`) : un échec métier n'a rien appliqué, le rejouer est
sans risque. Convention choisie faute d'une existante dans ce contrat pour HTTP — voir
`amoa/questions/L4-03.md`.

**Erreurs** : toute réponse non-2xx a la forme

```json
{ "error": { "code": "QUOTE_EXPIRED", "message": "…", "details": null } }
```

`code` vient du catalogue de la section [Catalogue d'erreurs](#catalogue-derreurs) — jamais un
message brut ou un code HTTP nu. Deux codes sont possibles sur **tout** endpoint sans être
répétés dans chaque section : `VALIDATION_ERROR` (corps de requête invalide) et
`INTERNAL_ERROR`. `UNAUTHORIZED` est possible sur tout endpoint authentifié (tous, sauf
`/auth/google`).

**Ressource d'un autre = introuvable, pas interdite (D54, `amoa/questions/REPONSES-2026-09-08.md`
§2).** Depuis J32, les contrôleurs cherchent course et document *au nom de l'appelant* : les
règles d'enregistrement L8-01 sont sur le chemin réel. Conséquence sur les codes — une course
ou un document que l'appelant n'a **aucun** droit de voir renvoie `RIDE_NOT_FOUND` /
`DOCUMENT_NOT_FOUND` (404), pas `RIDE_NOT_OWNED` / `DOCUMENT_NOT_OWNED` (403) : on ne confirme
pas son existence. Les codes `*_NOT_OWNED` (403) subsistent pour le cas où l'appelant **voit**
la ressource sans avoir le droit d'agir dessus — typiquement le chauffeur affecté qui appelle
`dispatch` ou `share` sur sa course, ou le client qui appelle `start` / `complete` /
`settle` (`DRIVER_NOT_IN_PROPOSAL`).

### Versionnement

`/v1` est figé. Toute rupture de compatibilité (suppression de champ, changement de type,
changement de sémantique d'un champ existant) crée `/v2` sans toucher `/v1`. Une app installée
sur le téléphone d'un chauffeur ne se met pas à jour à la demande — elle peut rester des mois sur
`/v1` pendant que le back-office évolue. Ajouter un champ optionnel à une réponse n'est pas une
rupture ; le rendre obligatoire l'est.

### Durée de validité d'une estimation

`POST /quote` renvoie `expiresAt`. Passé ce délai, `POST /rides` refuse la création avec
`QUOTE_EXPIRED` — sans quoi un client pourrait estimer à 6h du matin (tarif creux) et commander
à 18h (heure de pointe) au tarif du matin.

---

## Authentification — `auth.ts`

### `POST /auth/google`

Échange l'ID token Google contre un jeton applicatif (D4). Seul endpoint public de ce contrat.

- Requête : `{ idToken: string, role: 'client' | 'driver' }` — `role` détermine, au premier appel
  seulement, s'il faut créer un `babana.driver` ou rattacher un `res.partner` (rien d'autre dans
  le jeton Google ne le permet ; champ ajouté par L1-01, écart documenté dans
  `amoa/questions/L1-01.md`)
- Réponse : `{ accessToken, refreshToken, expiresIn, user: { id, role, displayName, photoUrl, phoneVerified } }`
- Erreurs : `INVALID_GOOGLE_TOKEN` (jamais `DRIVER_NOT_APPROVED` — un chauffeur non approuvé
  reçoit tout de même un jeton, avec un statut `pending` explicite ; ce sont les endpoints
  métier qui refusent ses actions, pas l'authentification, L1-01 critère 8) ; `ACCOUNT_IS_CLIENT`
  (409, 18 décembre) pour `role: 'driver'` sur un compte client existant, comme
  `/auth/otp/verify`

### `POST /auth/refresh`

- Requête : `{ refreshToken: string }`
- Réponse : identique à `/auth/google`
- Erreurs : `TOKEN_EXPIRED`, `TOKEN_REVOKED`, `UNAUTHORIZED`

### `POST /auth/logout`

- Requête : `{ refreshToken: string }`
- Réponse : `{ revoked: true }`
- Erreurs : `UNAUTHORIZED`

### `GET /me`

Profil de l'utilisateur courant (D35, 22 août). N'existait pas avant D35 : le profil figurait
dans la liste des « lectures secondaires » réservées au JSON-RPC natif d'Odoo (§5 de
`01-architecture.md`), qui n'accepte pas le jeton applicatif — Odoo y authentifie par session de
cookie ou par identifiants explicites. Toutes les lectures mobiles passent désormais par des
contrôleurs `/api/v1` explicites, celle-ci comprise.

- Requête : aucune
- Réponse : `{ id, role, displayName, photoUrl, phoneVerified, driverStatus?, nameRequired?, language? }` —
  le même objet que le champ `user` d'une session (`AuthenticatedUserSchema`, une seule
  définition)
- Erreurs : aucune au-delà des erreurs implicites (`UNAUTHORIZED`, `TOKEN_EXPIRED`)

`nameRequired` (11 décembre) : le client n'a pas encore donné son nom — un compte créé par
téléphone porte son numéro pour nom. L'app Client ne montre alors que l'écran « Votre nom », à
chaque ouverture, jusqu'à `POST /me/name`. Toujours faux pour un chauffeur. Absent d'un serveur
antérieur : faux.

`language` (I18N-EN, 20 décembre) : `fr` ou `en`, la langue de ses écrans et des textes que le
serveur compose pour lui (notifications push, SMS, motifs qui empêchent un chauffeur de passer en
ligne — `services/i18n.py`). Français par défaut. Absente d'un serveur antérieur : le téléphone
garde la sienne.

### `POST /me/language`

L'utilisateur choisit sa langue (I18N-EN, 20 décembre), client comme chauffeur.

- Requête : `{ language }` — `fr` ou `en`
- Réponse : le profil à jour (même objet que `GET /me`)
- Erreurs : `VALIDATION_ERROR` pour une autre valeur

### `POST /me/name`

Le client donne son nom (11 décembre).

- Requête : `{ displayName }` — coupé de ses espaces de bord, 2 à 60 caractères, au moins une
  lettre (un numéro de téléphone n'est pas un nom)
- Réponse : le profil à jour (même objet que `GET /me`), `nameRequired` faux
- Erreurs : `NAME_NOT_EDITABLE` (403) pour un chauffeur — son nom vient de son dossier ;
  `VALIDATION_ERROR` pour un nom hors des règles

`photoUrl` (13 décembre) : URL signée à durée limitée. Pour un chauffeur, la dernière photo de
profil **validée** par l'agence — celle que voient ses clients (`babana.driver_photo_url_ttl_seconds`,
3600 s) ; une nouvelle photo en attente ne la remplace pas. Pour un client, celle qu'il a donnée
(`POST /me/photo`, `babana.client_photo_url_ttl_seconds`, 3600 s). À défaut, la photo du compte
Google, à la seule connexion Google ; sinon `null`.

### `POST /me/photo`

Le client change sa photo de profil (13 décembre). Elle vaut tout de suite : seuls lui et le
chauffeur de sa course la voient (`GET /rides/{id}/client-photo`).

- Requête (multipart, comme `POST /driver/documents`) : `file` (JPEG ou PNG) et `contentType`
- Réponse : le profil à jour (même objet que `GET /me`)
- Erreurs : `PHOTO_NOT_EDITABLE` (403) pour un chauffeur — sa photo se dépose comme une pièce
  (`POST /driver/documents`, `profile_photo`), validée par l'agence ; `DOCUMENT_TYPE_MISMATCH`
  (type réel différent du type déclaré) ; `VALIDATION_ERROR` (fichier manquant, trop volumineux —
  `babana.document_max_upload_bytes` —, ni JPEG ni PNG)

### `POST /me/delete-account`

Suppression du compte (20 décembre), exigée par Google Play pour tout compte créé dans l'app. Sans
corps.

- Client : le compte est anonymisé (« Compte supprimé ») et archivé tout de suite ; numéro, photo,
  identifiant Google, jetons de session et de notification, tracés GPS de ses courses sont effacés.
  Ses courses restent, sans identité. Réponse `{ "status": "deleted", "requestedAt": null }` ; sa
  session ne vaut plus rien.
- Chauffeur : une **demande**, que l'agence traite dans le back-office (« Supprimer le compte »,
  refusé tant qu'une moto lui est affectée ou que son solde n'est pas à zéro). Réponse
  `{ "status": "requested", "requestedAt": "<ISO>" }`, la même date à chaque nouvel appel ; la
  session porte aussi `deletionRequestedAt`.
- Erreurs : `ACCOUNT_HAS_ACTIVE_RIDE` (409) — une course en cours ou qui attend un chauffeur.

---

## Connexion par téléphone (OTP) — `phone.ts`

Remplace Google Sign-In comme porte d'entrée des apps. Le numéro vérifié est l'identité du
compte ; chaque connexion passe par un code reçu par SMS. Les deux routes sont publiques (aucun
en-tête `Authorization`). `POST /auth/google` reste servi par Odoo le temps de la transition,
mais plus aucune app ne l'appelle.

### `POST /auth/otp/request`

- Requête : `{ phoneNumber, role, language? }` — `phoneNumber` E.164 camerounais (`+237[6-9]XXXXXXXX`),
  `role` `client` ou `driver` (fixe le rôle d'un compte créé ; pour un compte existant, voir
  `ACCOUNT_IS_CLIENT` à la vérification), `language` `fr` ou `en` (I18N-EN : la langue du SMS, et
  celle d'un compte créé par ce code ; un compte existant garde la sienne ; absente : français)
- Réponse : `{ verificationId, expiresIn }` — identique que le numéro ait déjà un compte ou non
- Erreurs : `RATE_LIMITED` (par numéro et par adresse, par heure), `SMS_UNAVAILABLE`

### `POST /auth/otp/verify`

- Requête : `{ verificationId, code }` (code à 6 chiffres)
- Réponse : une session, comme `/auth/google` (`AuthSession`) ; le compte est créé au premier
  passage, numéro marqué vérifié
- Erreurs : `OTP_INVALID` (mauvais code, on peut réessayer), `OTP_EXPIRED` (expiré, annulé après
  trop d'essais, remplacé par une nouvelle demande, ou inconnu — redemander un code),
  `RATE_LIMITED` (candidatures chauffeur), `ACCOUNT_IS_CLIENT` (409, 18 décembre : `role`
  `driver` pour le numéro d'un compte client — un compte garde son rôle d'origine ; ni session ni
  candidature, l'app chauffeur affiche le refus)

Le code n'est jamais renvoyé par l'API ni stocké en clair. Limites et durées : paramètres
`babana.otp_*` (`ir.config_parameter`).

---

## Estimation — `quote.ts`

### `POST /quote`

- Requête : `{ origin: LatLng, destination: LatLng, promoCode?: string }`
- Réponse : `{ quoteId, amount, currency: "XAF", distanceMeters, etaSeconds, expiresAt }`
- Erreurs : `PROMO_CODE_INVALID`

`distanceMeters` et `etaSeconds` sont calculés sur un modèle voiture (É8) — l'ETA affiché à
l'utilisateur passe par un facteur de correction côté application (L10-03), pas par ce contrat.

Prise en charge (26 octobre) : `breakdown.approachFare` facture la distance routière **moyenne**
des chauffeurs disponibles jusqu'au départ (`approachDistanceMeters`), au prix au km d'approche
de la règle — jamais supérieur au prix au km de la course. `breakdown.baseFare` est le forfait
fixe de la règle. Mesurée à l'estimation et gelée avec elle : le client paie ce qu'il a vu.

`pickupEtaSeconds` : temps d'arrivée du plus proche par la route (« Moto à ~N min »), `null` si
personne n'est mesurable. `validForSeconds` : durée de validité comptée à la réception — l'app
s'en sert pour son compte à rebours plutôt que de comparer `expiresAt` à l'horloge du téléphone.

---

## Cycle de vie de la course — `ride.ts`

Chaque endpoint ci-dessous correspond à une transition de
[`ride-state-machine.md`](./ride-state-machine.md) (C-03). Les préconditions détaillées et les
écritures Odoo associées y sont décrites ; elles ne sont pas redupliquées ici.

**D31 (amoa/questions/REPONSES-2026-08-18.md §3) : acceptation et refus n'ont plus de route HTTP
publique.** Seul chemin d'écriture désormais : `proposal.accept` / `proposal.reject` en temps réel
(C-02), résolus atomiquement côté service temps réel, puis écrits dans Odoo par le canal interne
(`/api/internal/rides/{id}/driver-accepted` / `driver-rejected`, jamais exposé publiquement). Le
reste de ce tableau a dérivé de l'avancement réel depuis sa rédaction initiale (L4-03) — en cas de
doute, le code (`packages/contracts/src/http/`) a raison, pas cette colonne.

| Endpoint | Transition | Erreurs spécifiques | Implémenté |
|---|---|---|---|
| `POST /rides` | `draft → requested` | `QUOTE_EXPIRED`, `QUOTE_NOT_FOUND`, `CLIENT_HAS_ACTIVE_RIDE` (course précédente acceptée ou commencée ; une course sans chauffeur accepté — recherche, proposition, refus — est annulée au nom du client par la nouvelle commande, 8 décembre), `VALIDATION_ERROR` (indication > 140 caractères) | Oui |
| `POST /rides/{id}/dispatch` | `requested → proposed` ou `rejected → proposed` (« Réessayer ») | `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_INVALID_TRANSITION`, `NO_DRIVER_AVAILABLE`, `VALIDATION_ERROR` (corps non vide) | Oui |
| `POST /rides/{id}/start` | `assigned → in_progress` | `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL` | Oui |
| `POST /rides/{id}/arrived` | aucune (`assigned`, écrit `arrived_at` une fois) | `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL` | Oui |
| `POST /rides/{id}/complete` | `in_progress → completed` | `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL` | Oui |
| `GET /rides/{id}/stops` | aucune (client ou chauffeur de la course ; arrêts atteints/quittés sans heure, départ de la prise en charge, seuils de détection de Paramètres > Babana — L6-21) | `RIDE_NOT_FOUND` | Oui (L6-21) |
| `GET /rides/{id}/client-photo` | aucune (chauffeur affecté ; `{ photoUrl }`, URL signée de la photo du client de `assigned` à la fin du trajet, comme son numéro — D42 ; `null` avant l'acceptation, après la course, ou sans photo — 13 décembre) | `RIDE_NOT_FOUND`, `DRIVER_NOT_IN_PROPOSAL` | Oui (13 décembre) |
| `POST /rides/{id}/stops/quote` | aucune (client, `in_progress` ; crée une cotation liée à la course, n'écrit rien sur elle) | `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_INVALID_TRANSITION`, `TOO_MANY_STOPS`, `ROUTE_UNAVAILABLE` | Oui (L4-14) |
| `POST /rides/{id}/stops` | aucune (client confirme la cotation : prix et distance prévus, un arrêt ; `ride.stop.added` au chauffeur) | `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_INVALID_TRANSITION`, `QUOTE_NOT_FOUND`, `QUOTE_EXPIRED`, `TOO_MANY_STOPS` | Oui (L4-14) |
| `POST /rides/{id}/stops/arrived` | aucune (chauffeur, `in_progress` ; `arrived_at` de l'arrêt une fois) | `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL`, `STOP_NOT_FOUND` | Oui (L4-14) |
| `POST /rides/{id}/stops/departed` | aucune (chauffeur ; `stopId` absent = départ de la prise en charge, `assigned`) | idem | Oui (L4-14) |
| `POST /rides/{id}/track` | aucune (chauffeur, course démarrée puis terminée ou annulée ; copie du trajet du téléphone, retenue si le temps réel n'a rien laissé — L4-16) | `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL` | Oui (L4-16) |
| `POST /rides/{id}/stops/unplanned` | aucune (chauffeur, `in_progress` ; « Arrêt client », créé déjà atteint) | idem | Oui (L4-14) |

### Réservation pour un tiers

Le champ facultatif `passenger` contient exactement `{ name, phone }`. Nom de 1 à 60 caractères après nettoyage, numéro camerounais normalisé (+237 et neuf chiffres selon le contrat téléphone Babana). Le serveur tolère aussi les séparateurs usuels et le préfixe 00237. Un objet incomplet ou nul donne `VALIDATION_ERROR`. L'absence du champ conserve la commande classique. Le devis et la course appartiennent au client connecté. Le passager paie en espèces, sans compte, SMS ni OTP. L'historique du client expose uniquement l'indicateur `thirdParty: true`.

Depuis le 28 décembre, `GET /api/v1/rides/{id}/passenger?includeBooker=1` ajoute `bookerPhone` (téléphone du titulaire ou null) sous les mêmes contrôles. Aucun numéro du titulaire accepté dans la requête de création. Le nom absent du formulaire devient un libellé générique non vérifié à la création. Les champs locaux du répertoire ne font pas partie de l’API.

`GET /api/v1/rides/{id}/passenger` retourne `{ name, phone }` au seul chauffeur affecté pendant `assigned` et `in_progress` (réponse privée non mise en cache). Sinon, accès refusé ou course introuvable. La photo du titulaire est masquée pour une course tiers. Ne jamais saisir de coordonnées personnelles dans un repère visible avant acceptation.

`POST /rides` accepte `{ quoteId, pickupNote?, pickupLabel?, dropoffLabel?, passenger? }` (libellés affichés des points, 120 caractères au plus, repris par l'historique et la facture) : `pickupNote` est un repère libre du client (« devant la pharmacie du rond-point »), 140 caractères au plus, transmis au chauffeur dès la proposition (`proposal.new.pickupNote`).

**Arrêts (L4-14).** Les événements d'arrêt ne sont pas des transitions : la course reste
`in_progress` (C-03 inchangée). `occurredAt` (facultatif, ISO avec fuseau, D40) est l'heure
mesurée par le téléphone ; le serveur la borne à [événement précédent du même point, réception]
et garde l'heure brute pour l'audit. **Aucune réponse ne porte de durée ni de montant
d'attente** : le client n'en est pas informé pendant la course (MULTISTOP §2, réponse 4).

`POST /rides/{id}/complete` ne porte **que la décision** (J24, `amoa/questions/L6-13.md`) : le
corps est vide, l'app dit « terminée » et rien d'autre. Le relevé du trajet (distance parcourue,
durée, tracé) vient du service temps réel qui l'a accumulé pendant la course (L3-10), jamais de
l'app. La réponse porte `{ ..., distanceMeters, durationSeconds, measured }` : `distanceMeters` /
`durationSeconds` sont **`null`** quand `measured` est faux — course terminée sans accumulation
disponible, aucune distance ni tracé enregistrés, écart de distance de L4-04 non calculé
(D30, D43).
| `POST /rides/{id}/cancel` | `{requested,proposed,assigned,rejected} → cancelled` | `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_INVALID_TRANSITION`, `NO_SHOW_TOO_EARLY` (motif `client_no_show` avant la fin du délai de grâce) | Oui |
| `POST /rides/{id}/rate` | (aucune — ride déjà `settled`) | `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RATING_NOT_ALLOWED`, `RATING_ALREADY_SUBMITTED` | Oui (L4-09) — une note par course, le commentaire reste au back-office |

`POST /rides/{id}/dispatch` : **le client ne choisit pas son chauffeur.** La course part au
chauffeur disponible le plus proche du point de prise en charge (par la route, dans le cercle de
recherche courant — voir ci-dessous), choisi et réservé atomiquement par le service temps réel. Corps
vide -- un corps qui désignerait un chauffeur est refusé (`VALIDATION_ERROR`). Après un refus ou
une expiration, le serveur sollicite de lui-même le suivant le plus proche, sans jamais
resolliciter un chauffeur du même tour, jusqu'à `babana.dispatch_max_attempts` chauffeurs ;
ensuite, ou s'il n'y a plus personne, la course reste `rejected` et le client reçoit
`ride.unmatched` (« Réessayer » rappelle `dispatch` : un nouveau tour). Les deux réglages sont
dans Paramètres > Babana.

**Recherche par cercles élargis (31 octobre).** La recherche commence dans le premier rayon
(`babana.dispatch_radius_meters`, 2 km). Personne : le serveur réessaie après
`babana.dispatch_widening_delay_seconds` (5 s) dans un rayon élargi de
`babana.dispatch_radius_step_meters` (2 km), autant de fois que `babana.dispatch_widenings` (2) —
2, puis 4, puis 6 km — et seulement ensuite « aucun chauffeur ». Si le premier cercle est vide,
`dispatch` répond **`202`** avec `searching: true` et `proposalExpiresAt: null` : le client
continue d'attendre, l'issue lui vient par le temps réel (`ride.assigned`, ou `ride.unmatched` une
fois les cercles épuisés). Une proposition faite répond `200` avec `searching: false`. Même
recherche par cercles après un refus. L'estimation (`POST /quote`) mesure la prise en charge et
« Moto à ≈ N min » dans le premier cercle qui compte un chauffeur.

Exemple — `POST /rides/{id}/dispatch`, corps `{}` ; réponse (`200`) :
```json
{
  "id": "11111111-2222-4333-8444-555555555555",
  "state": "proposed",
  "origin": { "latitude": 4.0511, "longitude": 9.7679 },
  "destination": { "latitude": 4.0611, "longitude": 9.7861 },
  "amount": 1200,
  "currency": "XAF",
  "createdAt": "2026-08-10T07:00:00+01:00",
  "assignedDriverId": "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  "proposalExpiresAt": "2026-08-10T07:00:30+01:00",
  "searching": false
}
```

Les exemples complets de chaque endpoint (requête et réponse) sont dans le code source, à côté
de chaque schéma — c'est la version qui ne peut pas diverger de l'implémentation, puisqu'un
test (`test/http.test.ts`) valide chaque exemple contre son schéma à chaque exécution.

---

## Encaissement — `settlement.ts`

### `POST /rides/{id}/settle`

Transition `completed → settled`. Espèces uniquement (D9).

- Requête : `{ amountCollected: MoneyAmount }`
- Réponse : `{ rideId, state: "settled", amountCollected }`
- Erreurs : `RIDE_NOT_FOUND`, `RIDE_INVALID_TRANSITION`, `DRIVER_NOT_IN_PROPOSAL`, `SETTLEMENT_AMOUNT_MISMATCH`

Depuis le 29 novembre, il n'y a plus de compte d'encaisse ni de plafond (D8 retiré au profit du
solde prépayé) : la réponse ne porte plus `driverCashBalance`, `cashLimit`, `cashLimitReached`
ni `marginRemaining`, et `GET /drivers/me/cash` et `POST /remittances` ont disparu.

### `GET /drivers/me/activity`

- Réponse : `{ day: Bucket[7], week: Bucket[7], month: Bucket[7] }`, `Bucket = { start: "AAAA-MM-JJ", rides, collected }`
- Erreurs : `DRIVER_NOT_APPROVED`

Recette encaissée (courses réglées, montant final) par jour, semaine (du lundi) et mois, du plus
ancien au plus récent, bornée dans le fuseau du compte (D45). Les trois vues en une réponse :
basculer de l'une à l'autre ne coûte aucun appel. La dernière barre « jour » est l'encaissé
d'aujourd'hui.

---

## Chauffeurs — `driver.ts`

`GET /drivers/nearby` a figuré ici au premier jet de C-01 (les 5 chauffeurs les plus proches,
D14) puis a été retiré du contrat, jamais implémenté : la découverte des chauffeurs proches se
fait entièrement par `nearby.subscribe` / `nearby.drivers` (C-02, `realtime-events.md`), un flux
WebSocket qui tient la liste à jour pendant que le client compare, ce qu'un `GET` ne ferait
jamais. Voir `amoa/questions/C-01R.md` §1. La forme partagée (`NearbyDriver`, garde-fous C2b :
réponse plafonnée à 5, schéma `.strict()`) reste définie dans `driver.ts` et sert désormais
uniquement `nearby.drivers` — depuis le 22 octobre, une position arrondie et une distance,
rien d'autre sur le chauffeur.

### `POST /drivers/me/availability`

- Requête : `{ online: boolean }`
- Réponse : `{ online: boolean }`
- Erreurs : `DRIVER_NOT_APPROVED`, `MOTORCYCLE_NOT_ASSIGNED`, `INSURANCE_EXPIRED`,
  `LICENSE_EXPIRED`, `PROFILE_PHOTO_REQUIRED`, `INSUFFICIENT_BALANCE`, `SELFIE_REQUIRED` — le
  premier motif de `GET /drivers/me/availability`

`PROFILE_PHOTO_REQUIRED` (13 décembre) : pas de course sans photo de profil validée — le client
voit celle de son chauffeur pendant la course. Le message dit si elle manque ou attend sa
validation ; une nouvelle photo en attente ne bloque pas un chauffeur dont une photo est déjà
validée. Vaut aussi pour la course directe, et la tâche planifiée de conformité met hors ligne
(après sa course) un chauffeur en ligne qui n'en a pas.

### Course directe — `direct.ts` (27 novembre)

Le chauffeur enregistre lui-même un client rencontré dans la rue, qui n'a pas l'application
(`amoa/questions/COURSE-DIRECTE-2026-11-27.md`). Transition `draft → assigned`
(`ride-state-machine.md`, 1 bis).

#### `POST /drivers/me/direct/quote`

- Requête : `{ origin, destination, stops? }` — `origin` est la position actuelle du chauffeur
- Réponse : la même que `POST /quote`, sans prise en charge (`approachFare` et
  `approachDistanceMeters` à 0, `pickupEtaSeconds` à `null`). Seule une course directe peut
  référencer cette estimation, et `POST /rides` la refuse (`QUOTE_NOT_FOUND`)
- Erreurs : `ROUTE_UNAVAILABLE`, `TOO_MANY_STOPS`

#### `POST /drivers/me/direct/rides`

- Requête : `{ quoteId, clientName, pickupLabel?, dropoffLabel?, stopLabels? }` — un nom de 1 à
  60 caractères, ni téléphone ni compte
- Réponse : le résumé de course, à l'état `assigned`, avec `distanceMeters`, `clientName`,
  `arrivedAt` (« Sur place », posé à la création) et `noShowGraceSeconds`
- Erreurs : `QUOTE_EXPIRED`, `QUOTE_NOT_FOUND`, `DRIVER_HAS_ACTIVE_RIDE` (une proposition vient de
  lui être réservée, ou il est en course), les refus du passage en ligne (`INSUFFICIENT_BALANCE`,
  `SELFIE_REQUIRED`, `PROFILE_PHOTO_REQUIRED`, …). Un chauffeur hors ligne passe en ligne.

---

## Documents chauffeur — `documents.ts`

Permis et pièce d'identité (L1-05, É2 -- la carte grise appartient à la flotte, pas au
chauffeur). Aucun objet n'est jamais public : toute lecture passe par une URL signée à durée
limitée.

### `POST /driver/documents`

Seul endpoint du contrat dont le corps n'est pas JSON : `multipart/form-data`, pas
`application/json` (`Content-Type` à ajuster côté app). C'est pourquoi il n'a pas de schéma de
requête généré comme les autres — voir `UploadDriverDocumentFieldsSchema` dans `documents.ts`
pour la forme des champs.

- Requête (multipart) : champ `file` (le document), plus les champs `documentType` (`'license'`,
  `'id_card'` ou `'profile_photo'`), `contentType` (type MIME déclaré par l'app), `expiresOn`
  (date ISO, **obligatoire si `documentType` vaut `'license'`**, critère d'acceptation 5)
- `profile_photo` (15 novembre) : une image JPEG ou PNG seulement (`VALIDATION_ERROR` sinon) ;
  requise pour l'approbation du dossier comme les deux pièces ; la dernière validée est la photo
  que le client voit à l'affectation (URL signée, `babana.driver_photo_url_ttl_seconds`, 3600 s)
- Réponse : `{ id, documentType, verificationStatus }`
- Erreurs : `VALIDATION_ERROR` (champ manquant, `expiresOn` absent pour un permis, fichier trop
  volumineux), `DOCUMENT_TYPE_MISMATCH` (le type MIME réel du fichier, détecté par signature,
  ne correspond pas à `contentType` — critère d'acceptation 4)

### `GET /driver/documents/{id}/url`

Le chauffeur pour ses propres documents, un gestionnaire pour tous les documents (L1-05) — pas
d'autre combinaison.

- Réponse : `{ url, expiresIn }` — URL signée, valide `expiresIn` secondes (critères
  d'acceptation 1 et 2 : rien n'est accessible sans cette URL, et elle expire)
- Erreurs : `DOCUMENT_NOT_FOUND`, `DOCUMENT_NOT_OWNED` (critère d'acceptation 3 : un chauffeur
  qui demande le document d'un autre chauffeur)

---

## Jetons d'appareil (push) — `devices.ts`

L7-01 (Firebase Cloud Messaging). Le serveur garde plusieurs jetons par compte (un compte,
plusieurs appareils) et un même jeton peut appartenir à plusieurs comptes (appareil partagé, ou
réinstallé). Le nettoyage d'un jeton périmé se fait sur retour d'envoi de Firebase, pas ici.

### `POST /devices`

Enregistre — ou réactive, si déjà connu — le jeton FCM du compte courant. Appelé à la connexion
et à chaque rotation du jeton signalée par Firebase.

- Requête : `{ token, platform }` — `platform` ∈ `'android' | 'ios' | 'web'`
- Réponse : `{ registered: true }`
- Erreurs : implicites uniquement (`VALIDATION_ERROR`, `UNAUTHORIZED`)

### `POST /devices/deactivate`

Déconnexion volontaire de cet appareil. Idempotent : un jeton inconnu ou déjà désactivé répond
`{ deactivated: true }`.

- Requête : `{ token }`
- Réponse : `{ deactivated: true }`
- Erreurs : implicites uniquement

---

## Bouton d'urgence — `incident.ts`

L8-04 (CDC §II.6). Déclenchable par le client ou le chauffeur — l'acteur se déduit du jeton
d'authentification, jamais transmis dans le corps. Réservé aux courses `assigned`/`in_progress`
(`TOGETHER_STATES`, `babana_ride.py`) : ni avant l'affectation, ni après un état terminal.
N'interrompt jamais la course elle-même.

### `POST /rides/{id}/incidents`

- Requête : `{ latitude, longitude, triggeredAt }` — `triggeredAt` est l'horodatage d'origine posé
  côté appareil, pas celui de réception serveur (peut différer si mis en file hors connexion puis
  rejoué)
- Réponse (`201`) : `{ id, status: "open", position, triggeredAt }`
- Erreurs : `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_NOT_ACTIVE`

Idempotent (en-tête `Idempotency-Key`) — c'est ce qui rend le rejeu hors connexion sûr : un
déclenchement mis en file localement, puis rejoué une fois le réseau revenu, ne crée jamais deux
incidents pour le même appui.

---

## Partage de trajet — `share.ts`

L8-03 (CDC §II.6). Réservé au client de la course. La page publique qu'un proche ouvre
(`https://babana.cm/s/{token}`) **n'est pas un endpoint de ce contrat** : elle est servie
directement par le service temps réel (`services/realtime/src/share/handler.ts` et `page.ts`),
sans authentification — c'est le jeton lui-même, opaque et non devinable, qui tient lieu
d'autorisation. Sa liste blanche de champs (position, ETA, destination, prénom du chauffeur,
gamme) est appliquée côté Odoo (`controllers/internal.py::resolve_share`), jamais par ce service.

### `POST /rides/{id}/share`

Crée un jeton de partage, ou reprend celui déjà actif pour cette course (un client qui rouvre
l'écran ne doit pas invalider un lien déjà envoyé par SMS).

- Réponse (`201`) : `{ token, url, expiresAt }` — `url` est l'adresse complète, apex jamais
  sous-domaine ; `expiresAt` est `null` tant que la course est active
- Erreurs : `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`, `RIDE_NOT_ACTIVE`

### `POST /rides/{id}/share/revoke`

Révocation immédiate. Idempotent : révoquer un jeton déjà révoqué, ou en l'absence de tout jeton
actif, réussit sans effet.

- Réponse : `{ revoked: true }`
- Erreurs : `RIDE_NOT_FOUND`, `RIDE_NOT_OWNED`

---

## Selfie de contrôle — `selfie.ts` (15 novembre)

### `GET /drivers/me/selfie`

- Réponse : `{ due, lastState, rejectionReason, dueAt, intervalHours }` — `due` : un selfie est à
  prendre avant le prochain passage en ligne (aucun, plus vieux que `intervalHours` —
  `babana.selfie_interval_hours`, 24 —, ou le dernier refusé)

### `POST /drivers/me/selfie`

- Requête (multipart) : `file` (image JPEG ou PNG, appareil photo avant dans l'app), `contentType`
- Réponse (201) : le nouvel état (`due: false`, `lastState: "pending"`) — un selfie en attente de
  revue compte : le chauffeur travaille pendant la revue
- Erreurs : `VALIDATION_ERROR` (pas une image), `DOCUMENT_TYPE_MISMATCH`

Sans selfie à jour, `POST /drivers/me/availability` (en ligne) répond `SELFIE_REQUIRED` (403). Un
selfie refusé au back-office met le chauffeur hors ligne — à la fin de sa course s'il en a une.

---

## Historique et factures — `history.ts`

### `GET /rides`

- Requête : `?cursor=<nextCursor de la page précédente>` (absent pour la première page)
- Réponse : `{ rides: RideHistoryEntry[], nextCursor }` — courses terminées (`completed`,
  `settled`, `cancelled`) du client, de la plus récente à la plus ancienne **par date de la
  course** ; taille de page fixée par le serveur (`babana.ride_history_page_size`, 20)
- `RideHistoryEntry = { id, reference, requestedAt, pickupLabel, dropoffLabel, dropoff, amount, status, invoiceAvailable }`

### `GET /rides/{id}/invoice`

- Réponse : `{ rideId, reference, invoiceNumber, invoiceDate, rideDate, pickupLabel, dropoffLabel, distanceMeters, driverName, amount, currency, breakdown, paymentMethod: "cash", email }`
- Erreurs : `RIDE_NOT_FOUND`, `INVOICE_NOT_AVAILABLE` (course non encaissée)

Le détail est celui gelé à la commande, jamais recalculé depuis la grille actuelle.

### `POST /rides/{id}/invoice/email`

- Réponse : `{ sent: true, email }`
- Erreurs : `RIDE_NOT_FOUND`, `INVOICE_NOT_AVAILABLE`, `CLIENT_EMAIL_MISSING`, `INVOICE_EMAIL_FAILED`

Même chemin d'envoi que l'envoi automatique à l'encaissement et le bouton du back-office (D57).

### `GET /rides/{id}/outcome`

- Réponse, selon `outcome` :
  - `{ outcome: "ongoing", rideId, state }` — rien de terminal, le suivi continue
  - `{ outcome: "completed", rideId, distanceMeters, durationSeconds, measured, amount, breakdown }` —
    exactement ce que `ride.completed` a porté (`completed` ou `settled`)
  - `{ outcome: "cancelled", rideId, cancelledBy, reason? }` — ce que `ride.cancelled` a porté
- Erreurs : `RIDE_NOT_FOUND` (course inconnue, ou pas celle de ce client)

Lecture seule (15 novembre). `ride.completed` et `ride.cancelled` ne sont poussés qu'une fois ; un
client en arrière-plan à ce moment-là restait sur « Course en cours ». L'écran de suivi relit cette
route quand l'app revient au premier plan et à chaque connexion rétablie.

---

## Ma moto — `motorcycle.ts` (20 décembre)

### `GET /drivers/me/motorcycle`

La moto de la flotte affectée au chauffeur (D6) : plaque, marque, modèle, année, gamme, état,
assureur, date d'expiration de l'assurance, et `insuranceStatus` (`valid`, `expiring`, `expired`,
`unknown`) décidé par le serveur avec `babana.expiry_alert_window_days`, la fenêtre d'alerte du
back-office. `motorcycle: null` sans moto affectée. `reports` : les 5 derniers signalements du
chauffeur sur cette moto.

### `POST /drivers/me/motorcycle/reports`

Signaler un problème sur la moto affectée : `{ kind: 'breakdown' | 'flat_tyre' | 'accident' |
'other', note?, cannotRide }`. Le gestionnaire de flotte le reçoit (Flotte › Problèmes signalés) ;
l'état de la moto ne change pas tout seul. Réponse 201 `{ report }`.

- Erreurs : `NO_MOTORCYCLE_ASSIGNED` (409) ; `VALIDATION_ERROR` (type inconnu, note non texte).

---

## Aide — `support.ts` (20 décembre)

### `GET /support`

L'aide des deux apps : `contact` (`phone`, `whatsapp`, `hours`, réglés dans Paramètres › Babana ›
Assistance ; `null` quand ils ne le sont pas) et `faq`, les questions fréquentes actives de
l'appelant (`babana.faq`, audience passagers, chauffeurs ou tous, dans l'ordre du back-office).
Question et réponse dans la langue du compte (21 décembre) : l'anglais quand l'agence l'a écrit,
le français sinon.

---

## Se former — `training.ts` (21 décembre)

### `GET /drivers/me/training`

Les fiches de formation actives (`babana.training.card`, Babana › Formation des chauffeurs), dans
l'ordre du back-office : `{ cards: [{ id, title, body, read }] }`. Titre et texte dans la langue du
chauffeur, le français quand l'agence n'a pas écrit l'anglais. `read` : le chauffeur a touché
« J'ai compris ». Réservé aux comptes chauffeur (401 sinon).

### `POST /drivers/me/training/{id}/read`

« J'ai compris » : le chauffeur est ajouté aux lecteurs de la fiche (l'agence voit qui l'a lue).
Un second appel ne change rien. Sans corps. Réponse 200 `{ card }`.

- Erreurs : `TRAINING_CARD_NOT_FOUND` (404, fiche inconnue ou archivée).

---

## Signalements de course — `rideReport.ts` (20 décembre)

### `POST /rides/{id}/reports`

« Signaler un problème » sur une course, depuis « Mes courses » : `{ kind, note? }`. Le client
choisit parmi `lost_item`, `price`, `driver_behaviour`, `route`, `no_helmet`, `other` ; le chauffeur parmi
`found_item`, `client_behaviour`, `payment`, `other`. Seuls le client et le chauffeur de la
course le peuvent. L'agence le traite (Babana › Signalements) ; la course n'est pas modifiée.
Réponse 201 `{ report }`.

- Erreurs : `RIDE_NOT_FOUND` (404, course inconnue ou d'un autre) ; `VALIDATION_ERROR` (problème
  inconnu pour ce rôle).
- `no_helmet` (20 décembre) : le « non » du client à « Le chauffeur vous a-t-il remis un
  casque ? », posé au démarrage de la course. Une fois par course : le renvoyer rend le même
  signalement (201).

---

## Adresses enregistrées — `places.ts` (20 décembre)

Le client seul (un chauffeur reçoit 401). Chaque adresse : `id`, `kind` (`home`, `work`,
`other`), `name` (« Maison », « Travail » ou le nom donné), `label`, `latitude`, `longitude`,
`landmark` (repère, ou `null`).

### `GET /me/places`

`{ places }` : Maison, puis Travail, puis les autres.

### `POST /me/places`

`{ kind, name?, label, latitude, longitude, landmark?, id? }`. Sans `id` : enregistre (201
`{ place }`) ; une nouvelle Maison ou un nouveau Travail remplace l'ancien ; `name` est exigé
pour `other` ; au-delà de `babana.client_places_max` autres lieux (10 par défaut, Paramètres ›
Babana › Adresses du client) : `PLACES_LIMIT_REACHED` (409). Avec `id` : modifie ce lieu, son
type ne change pas, ni remplacement ni plafond (200) ; `PLACE_NOT_FOUND` (404) s'il n'est pas à
l'appelant.

### `POST /me/places/{id}/delete`

Efface l'adresse, rend la liste à jour. `PLACE_NOT_FOUND` (404) si elle n'est pas à l'appelant.
(Le catalogue ne connaît que GET et POST.)

---

## Contacts de confiance — `trustedContacts.ts` (20 décembre)

Le client seul (un chauffeur reçoit 401). Chaque contact : `id`, `name`, `phone` (format
international). Le premier est le **contact d'urgence** (`res.partner.babana_emergency_contact`,
calculé), recopié sur un incident (L8-04). Aucun SMS ne part du serveur : l'app ouvre WhatsApp ou
un SMS déjà rédigé, envoyé par le client.

### `GET /me/trusted-contacts`

`{ contacts }`, dans l'ordre d'ajout.

### `POST /me/trusted-contacts`

`{ name, phone }`. Le numéro est normalisé (espaces, points, tirets retirés ; `00` devient `+`) puis
vérifié au format E.164 — sinon `VALIDATION_ERROR` (400). Au-delà de
`babana.trusted_contacts_max` (5 par défaut, Paramètres › Babana › Adresses et contacts du client) :
`TRUSTED_CONTACTS_LIMIT_REACHED` (409). Réponse 201 `{ contact }`.

### `POST /me/trusted-contacts/{id}/delete`

Efface le contact, rend la liste à jour. `TRUSTED_CONTACT_NOT_FOUND` (404) s'il n'est pas à
l'appelant.

---

## Catalogue d'erreurs

Généré depuis `errors.ts` dans `dist/json-schema/errors.json`. Reproduit ici pour lecture rapide.

| Code | Statut HTTP | Description |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Corps de requête hors schéma |
| `INTERNAL_ERROR` | 500 | Erreur inattendue côté serveur |
| `RATE_LIMITED` | 429 | Trop de requêtes |
| `INVALID_GOOGLE_TOKEN` | 401 | ID token Google invalide |
| `TOKEN_EXPIRED` | 401 | Jeton applicatif expiré |
| `TOKEN_REVOKED` | 401 | Jeton applicatif révoqué |
| `SESSION_REPLACED` | 401 | Compte chauffeur connecté sur un autre téléphone : la session de ce téléphone est fermée (15 novembre, un appareil par chauffeur). L'app oublie sa session sans passer hors ligne |
| `UNAUTHORIZED` | 401 | En-tête Authorization manquant ou malformé |
| `DRIVER_NOT_APPROVED` | 403 | Compte chauffeur non validé |
| `ACCOUNT_IS_CLIENT` | 409 | Connexion chauffeur (`role=driver`, OTP ou Google) d'un compte client : refusée, sans session ni candidature (18 décembre) |
| `PHONE_ALREADY_VERIFIED` | 409 | Numéro déjà rattaché et vérifié |
| `PHONE_NOT_VERIFIED` | 403 | Action nécessitant un numéro vérifié |
| `OTP_INVALID` | 400 | Code OTP incorrect |
| `OTP_EXPIRED` | 410 | Code OTP expiré |
| `SMS_UNAVAILABLE` | 503 | Envoi du SMS impossible |
| `QUOTE_EXPIRED` | 410 | Estimation expirée |
| `QUOTE_NOT_FOUND` | 404 | Estimation inconnue |
| `CLIENT_HAS_ACTIVE_RIDE` | 409 | Le client a une course acceptée ou commencée (`assigned`, `in_progress`) ; une course `requested`, `proposed` ou `rejected` est annulée par la nouvelle commande (8 décembre) |
| `PROMO_CODE_INVALID` | 400 | Code promo invalide |
| `RIDE_NOT_FOUND` | 404 | Course inconnue |
| `RIDE_INVALID_TRANSITION` | 409 | Transition interdite depuis l'état courant |
| `RIDE_NOT_OWNED` | 403 | Course n'appartenant pas à l'appelant |
| `NO_DRIVER_AVAILABLE` | 404 | Aucun chauffeur disponible dans le rayon |
| `DRIVER_ALREADY_TAKEN` | 409 | Chauffeur réservé entre-temps (réservation atomique) |
| `DRIVER_NOT_IN_PROPOSAL` | 403 | Chauffeur ne correspond pas à la proposition active |
| `PROPOSAL_EXPIRED` | 410 | Délai d'acceptation dépassé |
| `RATING_ALREADY_SUBMITTED` | 409 | Course déjà notée |
| `RATING_NOT_ALLOWED` | 403 | Notation impossible avant `settled` |
| `SETTLEMENT_AMOUNT_MISMATCH` | 400 | Montant déclaré ≠ montant dû |
| `LOCATION_REQUIRED` | 400 | Position requise et absente |
| `DOCUMENT_NOT_FOUND` | 404 | Document chauffeur inconnu |
| `DOCUMENT_NOT_OWNED` | 403 | Document n'appartenant ni à l'appelant ni consultable par lui |
| `DOCUMENT_TYPE_MISMATCH` | 400 | Type MIME réel du fichier différent du type déclaré |

`NO_DRIVER_AVAILABLE` est renvoyé par `POST /rides/{id}/dispatch` quand aucun chauffeur
disponible n'est à portée du point de prise en charge -- la course reste dans son état, le client
peut réessayer ou annuler.
