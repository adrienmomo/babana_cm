# PLAY-LAUNCH — Lancement du test fermé de 14 jours (5 décembre 2026)

Demande : tout faire pour lancer officiellement le test fermé de 14 jours des deux applications,
pages Google Play du site comprises, sans poser de question.

## 1. Site babana.dev (fait, commit 57f1045)

Les trois pages juridiques existaient en brouillon non publié (thème `theme_babana_v18`, rédigées
par un tiers avec des blancs et des formules « à confirmer »). Réécrites en version définitive
(source anglaise + traduction française complète), publiées et indexées ; le pied de page les
affiche automatiquement :

- https://babana.dev/politique-de-confidentialite
- https://babana.dev/cgu — tient lieu de licence utilisateur (EULA)
- https://babana.dev/suppression-compte — lien « suppression de compte » exigé par Google Play

Mises en ligne par l'API Odoo (clé de `babana.env.local`) **et** dans le dépôt (vues, `i18n/fr.po`,
`data/pages.xml`, test `verify_http.py`, README) : un `-u theme_babana_v18` ultérieur redonne le même
contenu. Le serveur de dev n'a pas été mis à jour par `git pull` (copies à la main des coéquipiers
sur le serveur : vérifier `git status` là-bas avant).

**Hypothèses à confirmer** :
- Éditeur nommé : **THC IT, Douala** (le compte développeur Google Play). Raison sociale exacte de
  l'exploitant, RCCM et siège social **non connus** : à ajouter dès que possible.
- Contact données personnelles : formulaire Contact et assistance + **developer@thc-it.cm**
  (aucune adresse dans Odoo : société « My Company » sans e-mail).
- Durées de conservation : celles de `site_parameters.py` (déjà proposées par le rédacteur),
  désormais présentées comme engagements. Plusieurs purges ne sont pas automatisées (README du thème).

## 2. Google Play — Babana (`cm.babana.client`)

Fait : politique de confidentialité ; publicités (aucune) ; identifiant publicitaire (non) ; appli
gouvernementale (non) ; fonctions financières (aucune) ; santé (aucune) ; localisation précise
(« Search nearby » + « One-time location sharing », justification écrite) ; catégorie Maps &
Navigation ; coordonnées publiques (developer@thc-it.cm, https://babana.dev) ; fiche FR complète
(descriptions, icône 512, bannière 1024×500, 4 captures de la course Google Maps du 3 décembre,
déclaration IA pour la bannière — photos du site générées avec Stitch) ; Data safety rempli
(enregistré en brouillon) ; test fermé « Alpha » : tous pays, liste « Babana Project Testers »
(12), URL de retour, **version 2 (1.1) en release enregistrée** (16,5 Mo au téléchargement).

## 3. Google Play — Babana Pro (`cm.babana.driver`)

Fait : politique de confidentialité ; publicités ; identifiant publicitaire ; gouvernementale ;
santé ; fonctions financières (« Other » : solde conducteur, recharge/retrait seulement demandés et
réglés en espèces à l'agence) ; Data safety rempli (brouillon) ; catégorie Maps & Navigation.

Complété le 6 décembre : coordonnées publiques publiées (developer@thc-it.cm, https://babana.dev) ;
fiche FR complète (descriptions, icône, bannière déclarée IA, 5 captures dans l'ordre) ; test fermé
« Alpha » : 178 pays, liste « Babana Project Testers » (12), URL de retour, **version 2 (1.1) en
release brouillon** (16,7 Mo). Vidéo mise en ligne par le maître d'ouvrage
(https://youtube.com/shorts/wpPPaR2ag5A) et déclarations Location permissions et Foreground service
(« User-initiated location sharing ») enregistrées le 6 décembre. Play refuse encore d'enregistrer
la release au-delà du brouillon tant que Sign in details n'est pas rempli.

## 4. Ce qui reste au maître d'ouvrage (bloquant pour l'envoi en revue)

1. **Sign in details**, les deux apps (je ne saisis pas d'identifiants dans un formulaire) :
   téléphone de test et code — passager +237 699 450 102, conducteur +237 690 110 201, code 000000
   (serveur api.babana.dev). Ce formulaire débloque « Target audience ».
2. **Target audience** : 18 ans et plus (âge minimum des CGU), pas destinée aux enfants. Débloque
   l'envoi des deux Data safety (déjà remplis, à enregistrer).
3. **Content rating** (questionnaire IARC) : l'acceptation des conditions IARC m'a été refusée par
   la garde de session. E-mail developer@thc-it.cm, catégorie « All other app types », réponses
   « non » partout sauf : partage de position avec d'autres utilisateurs (oui, conducteur ↔
   passager), échanges entre utilisateurs (messages rapides prédéfinis, appel).
4. ~~**Vidéo de localisation en arrière-plan**~~ (fait le 6 décembre) (Babana Pro, exigée par deux déclarations :
   Location permissions et Foreground service) : enregistrée sur l'AVD, à mettre sur YouTube en
   « Non répertoriée », puis coller le lien. Textes de la déclaration : `code/docs/play-store-declarations.md`.
   Fichiers : `../captures/babana-pro-background-location-fast.mp4` (44 s) et l'original
   (le dossier `captures/` à côté du dépôt contient aussi les images des deux fiches).
5. Babana Pro : une fois 1 fait, ouvrir la release brouillon de la piste « Alpha »,
   « Preview and confirm », puis « Save ».
6. **Publishing overview** de chaque app : « Send changes for review ». Le compteur de 14 jours
   démarre quand la release est publiée sur la piste fermée et que les 12 testeurs l'ont acceptée
   (lien d'adhésion affiché dans l'onglet Testers après publication).

## Constats annexes

- L'app chauffeur a affiché « Babana Pro isn't responding » au repos sur l'AVD (après plusieurs
  heures). Non investigué.
- Selfie approuvé créé à la main pour le chauffeur 711 (base locale) pour enregistrer la vidéo.
- Les mêmes bundles pointent vers le serveur de dev (api.babana.dev) : les testeurs utiliseront
  ce serveur, OTP fixé à 000000.

## Version 3 — OpenStreetMap seul (6 décembre)

Demande : publier une version 3 sans Google Maps, ni pour la carte ni pour la recherche.

- Code (commit 220defe) : `@babana/maps` sait chercher un lieu et géocoder à l'envers sur les
  données OpenStreetMap (service au format Photon), choisi par `BABANA_OSM_PLACES_URL` dans les
  deux apps — même règle que les tuiles : posée, elle remplace Google ; absente, rien ne change.
  Résultats filtrés au Cameroun et rapprochés de Douala (sans ce biais, « marché central »
  remontait Yaoundé, Malabo et N'Djaména avant Douala). Tests : `test/osmPlaces.test.ts`, choix du
  fournisseur dans `osmMapView.test.tsx`, amorçage des deux apps. `make test` : vert sauf les deux
  tests `app-names.test.ts` déjà rouges (ROAD-SNAP, WHITE-SCREEN).
- Bundles `dist/android/babana-{client,driver}-3.aab` (versionCode 3, 1.2), signés par les clés
  d'envoi : tuiles tile.openstreetmap.org, recherche photon.komoot.io, routage OSRM public, aucune
  clé ni adresse Google (vérifié dans le bundle JS ; la seule mention `googleapis` restante est
  Firebase, les notifications). Recette dans `code/docs/play-store.md`.
- Services publics sans garantie ni engagement de volume : acceptables pour 12 testeurs, à
  remplacer (ou héberger) avant la production. La navigation reste un lien vers l'app de guidage.
- **Pas encore vu dans l'app avec une connexion** : l'APK v3 démarre et ouvre l'écran de connexion
  (AVD, serveur de dev), mais une autre session utilisait les émulateurs en même temps (Metro,
  injecteurs GPS). Mes installations ont remplacé ses apps de débogage ; elles sont réinstallées,
  mais l'app Client de l'émulateur 5554 a perdu sa session (données effacées) : se reconnecter.
- Reste : téléverser les deux `.aab` (63 Mo, au-delà de ce que je peux envoyer depuis le
  navigateur) dans la bibliothèque de chaque app, puis une release v3 sur la piste « Alpha ».
  Babana : la version 2 est en cours d'examen ; Babana Pro : version 2 publiée en test fermé.

## Version 3 publiée : recherche muette et « Commander » en erreur (7 décembre)

Constat du maître d'ouvrage sur un téléphone (app Client v3) : départ et arrivée affichés en
coordonnées, recherche sans résultat, et « Une erreur inattendue s'est produite » à chaque
« Commander ». Deux défauts indépendants.

**1. Photon refuse l'identité d'Android.** photon.komoot.io répond 403 à `okhttp/4.x.y`, ce que
le `fetch` de React Native envoie sur Android quand l'app ne pose pas d'en-tête `User-Agent`
(vérifié par curl : 403 pour `okhttp/4.12.0` et `okhttp/4.9.2`, 200 pour `okhttp` seul, `Babana`,
`Dalvik/…`, `Mozilla/5.0`). Les tests Jest ne pouvaient pas le voir (fetch mocké). OSRM et les
tuiles OSM acceptent `okhttp`. Correctif : `@babana/maps` envoie `User-Agent: Babana` à Photon
(recherche et géocodage inverse) ; le module réseau Android garde un `User-Agent` posé par l'app
(`NetworkingModule.kt`, OkHttp n'ajoute le sien qu'en son absence). Test rouge puis vert dans
`packages/maps/test/osmPlaces.test.ts`. **Ne touche les testeurs qu'avec une version 4.**

**2. `POST /rides` en 500 quand une course est déjà active.** Journal du serveur de dev : course
C2026000062 commandée à 12 h 12, aucun chauffeur (`ride.unmatched` après les élargissements),
app fermée puis rouverte à 12 h 13 : l'accueil, pas l'attente — `rideResume.ts` ne rouvre que les
courses `assigned` / `in_progress`. Chaque nouvelle commande heurtait alors l'index
`babana_ride_one_active_per_client` (L4-01, critère 2 bis), remonté brut, puis la libération de la
clé d'idempotence échouait sur la transaction annulée (`InFailedSqlTransaction`) : 500.
Correctif serveur : `controllers/ride.py::_create_ride` pose un savepoint et traduit la violation
en **`CLIENT_HAS_ACTIVE_RIDE` (409)** — dans le contrôleur et pas dans `action_request`, dont deux
tests L4-02 attendent l'erreur de base brute. Code ajouté au catalogue (`@babana/contracts`,
`CreateRideErrors`, message de l'app, `docs/contracts/http-api.md`). Test rouge (500, même trace
qu'en production) puis vert dans `test_ride_controller.py`, avec rejeu de la même clé après
annulation. Les apps v3 afficheront encore le message générique pour ce code (inconnu d'elles).

Je propose D-suivant : `CLIENT_HAS_ACTIVE_RIDE` (409) entre au catalogue C-01 de `createRide`,
pendant client de `DRIVER_ALREADY_TAKEN` pour l'index chauffeur — la spécification L4-03 ne
nommait que la traduction côté chauffeur.

**Données du serveur de dev (accord du maître d'ouvrage)** : deux clients bloqués de la même
façon, débloqués par la transition d'annulation (rôle superviseur, motif écrit) :
C2026000062 (+237699336312, aujourd'hui) et C2026000031 (+237698966719, depuis le 9 novembre).

**Reste, décidé par le maître d'ouvrage** : une app relancée pendant la recherche doit rouvrir
l'écran d'attente (Réessayer / Annuler), comme le suivi pour une course affectée. Fait, voir
ci-dessous.

État des suites pour ce commit : maps 143/143, contracts 157/157, api-client 107/107, Odoo
`TestRideController` + `TestRideStateMachine` + `TestRideModel` 89/89, `make lint` vert.
`make test` complet : à passer avec la reprise de l'attente. `make typecheck` : deux erreurs
antérieures dans `services/realtime/test` (`internal.test.ts:888`, `outbox.test.ts:449`),
fichiers non touchés ici.

### Reprise de l'attente après une relance (7 décembre, décision du maître d'ouvrage)

Cause du blocage ci-dessus : `rideResume.ts` ne rouvrait que le suivi (`assigned`,
`in_progress`). Choix retenu parmi trois (rouvrir l'attente / annulation par le serveur à
l'épuisement / message seul) : rouvrir l'attente.

- `session.synced` gagne `clientPendingRide` (facultatif, strict) : points avec libellé, arrêts
  dans l'ordre, montant annoncé, heure de commande — pour une course `requested`, `proposed` ou
  `rejected`. Odoo le fournit (`/internal/session/active-ride`,
  `babana.ride._babana_client_pending_ride_details`), le service temps réel le relaie tel quel
  (aucune donnée durable de son côté, invariant 1), l'app rouvre l'attente seule dans la pile
  (`replaceWithRideFlow`, comme après « Commander »).
- **L'attente rouverte ne relance pas la recherche** : `proposed` attend la réponse du chauffeur ;
  `requested` / `rejected` montrent « Aucun chauffeur… » avec Réessayer / Annuler. Relancer reste
  une décision du client — une relance d'app ou une reconnexion n'écrit rien (invariant 1). Un
  `requested` dont la chaîne d'élargissement tourne encore (≈ 10 s) affiche donc « aucun
  chauffeur » quelques secondes trop tôt ; un chauffeur trouvé entre-temps arrive quand même par
  `ride.assigned`.
- Test existant modifié, à relire : `test_active_ride_for_client_returns_the_one_active_ride`
  attendait la réponse exacte `{rideId, state}` pour une course `proposed`. La décision du jour
  y ajoute `clientPendingRide` : l'identifiant et l'état restent vérifiés, la présence du nouveau
  champ (et l'absence de `clientRide`) est désormais affirmée, avec la date de la décision.
- Tests : contrat (`realtime.test.ts`, forme stricte), Odoo
  (`test_active_ride_for_client_still_searching_carries_what_the_waiting_screen_needs`),
  temps réel (`resync.test.ts`), app (`rideResume.test.ts`, `WaitingScreen.test.tsx`), chacun vu
  rouge puis vert. Un passage de `rideResume` + `WaitingScreen` a échoué une fois (1/35) sans
  détail capturé ; huit passages suivants verts — non reproduit, signalé ici plutôt que tu.
- **Vu sur l'émulateur** (app Client de débogage, pile locale, réglages de la v3 : tuiles OSM,
  Photon, OSRM) : départ « vers 5N.439 » (géocodage inverse Photon, là où la v3 affichait des
  coordonnées), recherche « marche deido » → lieux de Douala, commande sans moto → « Aucun
  chauffeur… », app tuée (`am force-stop`) puis relancée → l'attente revient avec les mêmes points
  et le même prix, la course n'a aucune écriture de plus que sa création ; « Annuler » → course
  `cancelled` (client), retour à l'accueil.

Pour que les testeurs en profitent : pousser `master`, mettre à jour le serveur de dev (`git
pull`, `-u babana`, redémarrage d'Odoo, reconstruction du temps réel sous pm2), puis bundles
**version 4** (`BABANA_VERSION_CODE=4`, recette `docs/play-store.md`). Le serveur mis à jour reste
compatible avec la v3 : champ de plus ignoré par son contrat, et `CLIENT_HAS_ACTIVE_RIDE` y
retombe sur le message générique.

**État des suites (les deux commits du jour)** : `make test` lancé en entier, interrompu par la fin
de session pendant `test/` — même blocage que le 2 décembre (un test de concurrence dépasse son
délai, sa boucle survit à `after()`, le processus ne se termine jamais). Repris étape par étape :
Odoo 1 280 / 1 280 ; api-client 107, contracts 157, maps 143, navigation 4, temps réel 312, Client
253, Chauffeur 515 — tous verts ; vérificateurs de contrat, bundle web, `bootstrap.sh`, nginx et
résilience (3/3) verts. `test/` : 108 / 111. Rouges : les deux `config/app-names.test.ts` (déjà
rouges, 1er et 6 décembre) et **un scénario de `concurrency/ride-transitions` différent à chaque
passage** — scénarios 2 et 3 au premier (délai dépassé, chauffeur « jamais apparu dans
nearby.drivers »), scénario 1 au second (« chauffeur inattendu ») ; le fichier seul, pool vide :
3/3 verts. Cause déjà décrite le 2 décembre (`PRIORITE-ANNULATION-2026-12-02.md`) : deux fichiers
de `test/` posent leurs chauffeurs aux mêmes coordonnées et tournent en parallèle. Ce lot ne touche
ni la recherche ni la réservation. La tâche proposée alors (coordonnées propres à chaque fichier,
sockets fermées par chaque test) reste à faire — c'est un test instable, donc un défaut, pas un
inconvénient. `make lint` vert ; `make typecheck` : les deux mêmes erreurs antérieures de
`services/realtime/test`. Pas de passage sur base fraîche (`make reset` effacerait la base locale
du maître d'ouvrage) : à faire avant la version 4.

## Déploiement et version 4 (7 décembre, après le push du maître d'ouvrage)

**Serveur de dev** (`5d2cd9b` → `348bfc7`, README « Mise à jour du code ») :
- Sauvegarde d'abord : `/var/lib/babana/backups/20261207-1521-before-update/` (`babana.dump`
  lisible, 489 tables ; `filestore.tgz`, 924 entrées). Arbre du serveur propre avant le `git pull`.
- `-u babana` (Odoo arrêté) : met aussi à jour `babana_website_intake` et `theme_babana_v18`, qui
  en dépendent — dont les pages juridiques liées aux fiches Play. Vérifié avant : les pages en ligne
  portaient déjà le texte du 5 décembre (FR et EN), rien de visible ne change. Aucune erreur
  (avertissement connu : `babana.website.submission.limit` sans règle d'accès, module
  `babana_website_intake`). Traductions non écrasées.
- Temps réel : `npm ci`, contracts et realtime construits, `pm2 reload`.
- Vérifié de l'extérieur : santé API et temps réel, `/`, `/politique-de-confidentialite`, `/cgu`,
  `/suppression-compte` (200), `/web/login` toujours 404 sur l'apex, back-office 200. Par l'API, avec
  le passager de test : commande 201, seconde commande **409 `CLIENT_HAS_ACTIVE_RIDE`**,
  `session.synced` porte **`clientPendingRide`** (même course, points, 525 FCFA, heure), course
  annulée ensuite. Aucun `dispatch` appelé : aucun chauffeur sollicité.

**Bundles version 4** (`versionCode` 4, `1.3`, recette OpenStreetMap seul de `docs/play-store.md`) :
`dist/android/babana-client-4.aab` et `babana-driver-4.aab`, signés par les clés d'envoi.
- **Défaut trouvé dans `infra/scripts/android-bundles.sh`** : au premier passage, Gradle a jugé
  « UP-TO-DATE » la tâche du bundle JS de Babana Pro et y a remis le JS de la version 3 — ses
  entrées ne couvrent pas `packages/*`, et rien n'avait changé sous `apps/driver`. Le `.aab` était
  signé, à l'hôte d'API attendu, donc accepté par le script : Babana Pro v4 aurait gardé la
  recherche Photon cassée. Vu en inspectant le bundle (ni l'en-tête `User-Agent` ni le nouveau
  code d'erreur). Correctif : la tâche est forcée (`createBundleReleaseJsAndAssets --rerun`), et
  le script **refuse un bundle JS plus ancien que le build**. Garde écrite d'abord et vue rouge
  (second passage sans correctif : « client : bundle JS non régénéré »), puis verte avec le
  correctif. Pas de test automatisé : le script exige les clés d'envoi (hors dépôt) ; la preuve
  est ce passage réel, conformément à D62.
- Contenu vérifié dans les deux bundles : `photon.komoot.io`, l'en-tête `User-Agent`,
  `CLIENT_HAS_ACTIVE_RIDE`, `clientPendingRide` (et `resumedState` dans Babana), `api.babana.dev` ;
  aucune adresse de recherche Google.
- **Non fait** : installer ces bundles de release sur un appareil (les écrans ont été vus avec
  l'app de débogage, mêmes réglages) ; suite complète sur base fraîche.
- Reste au maître d'ouvrage : téléverser les deux `.aab`, release v4 sur la piste « Alpha »,
  envoi en examen.

## « Je ne vois pas les motos autour de mon départ » (7 décembre, soir)

**Ce que le serveur de dev montrait** (api.babana.dev) :
- Pendant le test du maître d'ouvrage (12 h 12 – 12 h 31), **aucun chauffeur en ligne** : le
  dernier était passé hors ligne à 11 h 53. Deux veilles de la file des chauffeurs disponibles
  (Redis) de 17 h 37 à ~19 h 22 : aucun chauffeur en ligne non plus.
- Matinée (adresse 129.0.205.15, les deux apps sur le même réseau, sans doute le même
  téléphone) : Aristide Mbarga en ligne à 11 h 03 (après un selfie) puis 11 h 39 – 11 h 53 (course
  directe créée puis annulée à 11 h 41) ; l'app Client ouverte à 11 h 52.
- Seul Aristide peut passer en ligne aujourd'hui ; Emmanuel Ndoumbè devra refaire un selfie
  (> 24 h) ; Cédric Ewané, Guy Njoya et Roland Kotto ont un solde nul (`INSUFFICIENT_BALANCE`).
  **Guy Njoya et Roland Kotto portent en plus une clé `admin-hold` dans Redis alors qu'ils sont
  approuvés** (aucune trace de suspension côté Odoo) : rechargés, ils resteraient invisibles.
  Non corrigé, à décider.
- Écarté par le code : une course directe annulée qui laisserait le chauffeur « engagé » (la
  réconciliation l'efface en 20 s et le journalise ; aucun avertissement aujourd'hui) ; l'horloge du
  téléphone (les envois sont datés à l'heure estimée du serveur).

**Reproduction sur la pile locale** (même code serveur), deux émulateurs : chauffeur 711 en ligne à
430 m du départ → dans le pool, et l'accueil Client affiche « Moto disponible · 1 en ligne » ;
Babana Pro renvoyé à l'écran d'accueil du téléphone : ses positions continuent d'arriver (plus de
30 min, la moto déplacée en arrière-plan se déplace dans le pool). **Mais aucune moto dessinée** :
toutes les cartes ouvrent au zoom 17 (choisi le 3 décembre, ~±250 m) alors que le serveur cherche
les motos à 3 km. Ramenée à 110 m, la moto apparaît.

**Décision du maître d'ouvrage (7 décembre, à numéroter au débrief)** : une fois par départ, à
l'arrivée de la première liste non vide, la carte de l'accueil s'élargit juste assez pour montrer
le départ et les motos proches, puis ne bouge plus ; jamais pendant que le client fait glisser la
carte. Le zoom 17 reste celui d'ouverture.

**Réalisé** :
- `@babana/maps` : `zoomToReveal` (`src/reveal.ts`, zoom entier le plus serré ≤ 17 où tous les
  points tiennent autour d'un centre fixe, marges 40 / 96 dp) et la prop `reveal` ({ key, points })
  dans les trois fournisseurs : Google natif (`getCamera` / `animateCamera`), Leaflet (zoom calculé
  côté app, appliqué par la page), Google JS (web). Règles communes : le centre ne bouge pas (sur
  l'accueil, c'est le départ sous le réticule), une fois par clé, jamais plus serré que le zoom
  courant, jamais sous un doigt posé, et **jamais relayé comme une désignation** — la page Leaflet
  efface le drapeau de geste laissé par un simple toucher, le web ignore le « idle » qui suit.
- Accueil Client : `reveal` posé une fois par abonnement (donc par départ), à la première liste non
  vide, seulement si la carte est encore sur le départ.
- Tests vus rouges puis verts : `reveal.test.ts` (contrôlé par un calcul indépendant en mètres),
  `osmReveal.test.ts` (script réel de la page, Leaflet simulé), `MapView.test.tsx` (Google natif),
  `osmMapView.test.tsx`, `webMapView.test.tsx`, `HomeScreen.test.tsx` (5 cas). Suites : maps 158,
  Client 258, Chauffeur 515 ; lint vert ; typecheck : les deux erreurs antérieures de
  `services/realtime/test`.
- **Vu sur l'émulateur** : moto à 430 m, carte élargie au zoom 15 autour du départ, moto visible,
  départ et arrivée intacts ; glisser la carte désigne ensuite l'arrivée normalement, sans nouveau
  recadrage.

Pour les testeurs : changement de l'app Client seule — à embarquer dans le prochain bundle (la v4
construite cet après-midi ne le contient pas).

**Suite, à la demande du maître d'ouvrage (bundles v4 jamais envoyés)** :
- Bundles v4 supprimés et reconstruits depuis `89012d0` (arbre propre, même recette, même
  `versionCode` 4 / `1.3`) : `dist/android/babana-{client,driver}-4.aab`, bundle JS régénéré pour
  les deux apps (garde du script). Contenu vérifié : la révélation des motos (`depart-`, `osm-map` ;
  `revealKey`, `touchcancel` et `state.reveal.zoom` dans la page Leaflet, stockée en UTF-16 par
  Hermes), plus les correctifs de l'après-midi (`User-Agent`, `CLIENT_HAS_ACTIVE_RIDE`,
  `clientPendingRide`, `resumedState`), Photon, api.babana.dev, aucune adresse Google.
- Non-habilitations levées sur le serveur de dev pour Guy Njoya et Roland Kotto (dossiers
  `approved`), par le chemin officiel — `realtime_client._notify_driver_available_now`, l'appel que
  fait Odoo à la réactivation d'un dossier, sans écriture en base. Plus aucune clé `admin-hold` sur
  le serveur. Leur solde reste nul : ils ne peuvent toujours pas passer en ligne sans recharge.

Constat annexe : la base Redis **locale** porte des centaines de drapeaux « en ligne » et ~30
chauffeurs dans le pool, restes des suites de test (interrompues) autour de (4,05 ; 9,70).

## Version 4 installée, mêmes symptômes ? (8 décembre, matin)

**Constat du maître d'ouvrage** : après mise à jour de l'app, la recherche reste muette et
« Commander » affiche toujours « Une erreur inattendue s'est produite. Réessayez dans un instant. »

**Vérifié** :
- Le bundle `dist/android/babana-client-4.aab` contient bien les trois correctifs : l'identité
  `Babana` envoyée à Photon, le message de `CLIENT_HAS_ACTIVE_RIDE` (« Vous avez déjà une course en
  cours… », stocké en UTF-16 par Hermes) et la reprise de l'attente (`clientPendingRide`,
  `resumedState`).
- Photon, ce matin : 200 avec l'identité `Babana`, 403 avec `okhttp/4.12.0`.
- Serveur de dev : Odoo et temps réel sur `348bfc7`. L'essai de 06:41 (heure de Douala) a reçu
  **409 `CLIENT_HAS_ACTIVE_RIDE`** trois fois, plus aucun 500. Course `46f5ced5` commandée à
  06:41:02, encore en recherche ; le client se reconnecte à 06:41:23 puis 06:41:54 (`/me`,
  `/devices`, `/rides`) et recommande depuis l'écran de commande au lieu de retrouver l'attente.
- Une app de version 3 ne connaît pas le code `CLIENT_HAS_ACTIVE_RIDE` : la réponse ne passe pas
  son schéma d'erreur et devient `INTERNAL_ERROR`, dont le message est **exactement** celui vu sur
  le téléphone. Recherche muette, attente non reprise, message identique : le téléphone exécute
  encore le JavaScript de la version 3. Le serveur ne peut pas le confirmer (aucune requête ne
  porte la version de l'app) ; à vérifier sur le téléphone (Paramètres > Applications > Babana :
  1.3 attendu) et dans la Play Console (version 4 envoyée en revue ? publiée sur « Alpha » ?).
- Essai fait aux environs de Yaoundé (3,78 ; 11,61), hors de Douala : sans incidence sur ces
  défauts (zone 1 attribuée, tarif calculé).

### Une nouvelle commande annule la course sans chauffeur (décision du maître d'ouvrage)

**Décision, 8 décembre** : « si un client crée une nouvelle course, elle annule automatiquement
toute course non réservée ; elle n'annule pas une course en cours ». Je propose D-suivant : une
commande annule, au nom du client, ses courses qu'aucun chauffeur n'a acceptées (`requested`,
`proposed`, `rejected`) ; une course `assigned` ou `in_progress` refuse la commande
(`CLIENT_HAS_ACTIVE_RIDE`, 409) sans rien écrire. *À numéroter au débrief.*

`rejected` est inclus (« toute course non réservée ») : l'index ne l'oppose pas à une nouvelle
course, mais laissée telle quelle elle resterait en attente de « Réessayer » à côté de la nouvelle.
Elle prend la catégorie `abandon_after_rejection`, comme toute annulation après refus.

**Réalisé** :
- `babana.ride._babana_cancel_unbooked_rides(client)` (`models/babana_ride_state.py`) : refuse
  (`ClientHasOngoingRide`) si une course est `assigned`/`in_progress`, sinon annule chaque course
  sans chauffeur accepté par `action_cancel` (invariant 2), acteur `client`, motif « Remplacée par
  une nouvelle commande du client ». Une écriture par course remplacée, déclenchée par la décision
  du client (invariant 1).
- `POST /rides` : appel après la validation de l'estimation (une estimation invalide n'annule rien),
  **hors du savepoint** de la création (D33 : `action_cancel` enregistre ses notifications au
  commit) ; même nettoyage que `POST /cancel` pour une course `proposed` — réservation du chauffeur
  relâchée et engagement effacé au commit (`notify_cancellation_async`). L'index reste le garde-fou
  d'une commande concurrente (savepoint et 409 inchangés). La recherche du temps réel s'arrête
  d'elle-même : `continue_search` est sans effet sur une course annulée.
- Contrat : description de `CLIENT_HAS_ACTIVE_RIDE` (`packages/contracts/src/http/errors.ts`) et
  `docs/contracts/http-api.md`. Le message de l'app (« Vous avez déjà une course en cours.
  Annulez-la avant d'en commander une autre. ») reste juste pour une course acceptée.
- Tests (`test_ride_controller.py`) vus rouges puis verts : course en recherche, course proposée
  (réservation du chauffeur relâchée), course refusée remplacées ; course acceptée (409, rien
  d'écrit, clé d'idempotence non mise en cache) et course commencée avec une course refusée à côté
  (409, la refusée n'est pas annulée) jamais touchées. **Test modifié** :
  `test_create_ride_while_one_is_active_is_client_has_active_ride_not_an_internal_error` attendait
  un 409 derrière une course *en recherche* — exactement ce que la décision change ; il devient
  `test_create_ride_never_cancels_a_ride_a_driver_has_accepted` (même vérification du 409 et de la
  clé, derrière une course acceptée).

Effet pour les testeurs, **sans nouvelle version de l'app** une fois le serveur mis à jour : même
une app restée en version 3 commande à nouveau après une relance (la course en recherche est
annulée), et la course `46f5ced5` restée en recherche sur le serveur sera annulée par la prochaine
commande de ce client.

**État des suites** (base locale, pas une base fraîche — `make reset` effacerait la base de travail
du maître d'ouvrage) : Odoo **1284 tests, 0 échec** ; contrats 157 verts, `tsc` et build verts ;
`make lint` vert (un avertissement antérieur dans `packages/maps/src/routing.ts`) ; suites
d'intégration (`test/`, Odoo relancé sur ce code) 109/111 — les deux rouges sont
`config/app-names.test.ts`, déjà rouges et signalés depuis le 1er décembre (nom sous l'icône iOS
remplacé par le logo). Pas encore déployé sur le serveur de dev : en attente du push.

## 8 décembre — motos et activation des chauffeurs testeurs (serveur de dev)

À la demande du maître d'ouvrage (« ce sont tous des comptes testeurs, il faut les activer »),
sur `admin.babana.dev`, par `odoo shell` sous l'utilisateur admin et par les méthodes des boutons du
back-office :
- **Quatre motos créées et affectées** (`babana.assignment`, historique tenu) : `LT 9101 TB` →
  chauffeur 6 (+237654369998), `LT 9102 TB` → 7 (+237679646388), `LT 9103 TB` → 8,
  `LT 9104 TB` → 9 (+237651089999). Sanili SL125 2024, gamme standard, assurance « Assurance de
  test » jusqu'au 31/12/2027. `LT 231 SR` (créée à la main ce matin) et `LT 2288 CF` restent
  disponibles.
- **Dossiers 6 et 9 approuvés** par `action_approve` : les pièces du 9 étaient déjà vérifiées ; les
  trois pièces du 6, téléversées ce matin (fichiers présents dans MinIO), vérifiées par
  `action_verify`. Fiches employé « Testeur 9998 » et « Testeur 9999 » (le client lit le premier
  mot : « Testeur »).
- **Dossiers 7 et 8 approuvés sans pièces**, décision du maître d'ouvrage : aucune pièce
  téléversée, `action_approve` les refuse. Mêmes écritures qu'`action_approve` moins le contrôle
  des pièces, par l'ORM (journal d'audit et temps réel inchangés), motif posé au fil du dossier.
  Fiches « Testeur 6388 » et « Manfouo Teufa Cerena Merveille ».
- **Recharge de 5 000 FCFA chacun**, reçu `TEST`, par l'assistant de recharge.
- Reste un seul blocage pour passer en ligne : le **selfie**, pris dans l'app (un selfie en attente
  suffit, aucune revue n'est requise).

**Croisements avec le back-office, à arbitrer :**
- Le dossier 6 avait été **rejeté à 16 h 11 UTC le même jour** par l'utilisateur 16
  (manfouomerveille9@gmail.com) : « pas de piece », sans ouvrir ses pièces (aucun accès au journal).
  L'approbation de 16 h 24 l'a renversé.
- Le dossier 8 est désormais rattaché à l'**utilisateur 16, compte interne administrateur**, au lieu
  du compte téléphone `phone:+237687901706` (utilisateur 19) qui l'a créé. Changé dans le
  back-office entre 16 h 15 et 16 h 25 UTC, pas par cette session. L'app Babana Pro connectée par
  ce numéro ne retrouve plus ce dossier. Tentatives au même moment d'ajouter des pièces au dossier 8
  depuis la fiche chauffeur, sans fichier : trois refus sur `storage_key` non nul — la fiche laisse
  créer une ligne de pièce qui ne peut pas exister.

**Défaut latent relevé, non corrigé** : `babana.driver.motorcycle_id` est calculé sans
`@api.depends` ; dans une même transaction, une affectation suivie d'une approbation est refusée
(« aucune moto n'est affectée »), la valeur lue avant l'affectation restant en cache. Sans effet au
back-office, où les deux gestes sont deux requêtes ; contourné ici par un commit et
`invalidate_all()` entre les deux.

## 8 décembre — motos proches montrées dans un rayon de 8 km

Décision du maître d'ouvrage : les apps montrent les chauffeurs dans un rayon de **8 km** (3 km
depuis le 15 novembre, 5 km avant). Seule l'app Client montre des motos proches ; l'app Chauffeur
n'en montre aucune.
- `NEARBY_MAX_RADIUS_METERS` passe de 3 000 à **8 000** par défaut
  (`services/realtime/src/config.ts`). L'app Client n'envoie pas de rayon : rien ne change dans
  les apps, aucune nouvelle version n'est nécessaire. Le serveur de dev ne surcharge pas la valeur
  (`/etc/babana/babana.env`) : elle y prend effet avec le déploiement du code.
- Inchangés : la recherche de chauffeur (`babana.dispatch_radius_meters`, réglages Odoo), la prise
  en charge facturée (cercles de cette même recherche, D81), le plafond de 5 motos montrées, et
  l'élargissement L3-08 (plafond 15 km, toujours au-dessus de 8 km).
- Effet visible : la carte d'accueil s'élargit une fois pour montrer les motos comptées ; une moto
  à 8 km la fait s'ouvrir vers le zoom 11, soit à peu près tout Douala.
- **Test modifié** (décision, pas adaptation au code) :
  `15 novembre -- ... 3 km par défaut` devient `8 décembre -- ... 8 km par défaut` dans
  `services/realtime/test/nearby.test.ts` : une moto à ~5 km (cachée à 3 km) est montrée, une à
  ~8,9 km ne l'est pas. Vu rouge (3000 !== 8000), puis vert.
- Contrat et documentation : commentaire de `NearbySubscribePayloadSchema` et
  `docs/contracts/realtime-events.md`.
- Constat annexe : `tsc` du service temps réel était déjà rouge avant ce changement, deux erreurs
  dans des tests (`test/internal.test.ts:888`, `test/outbox.test.ts:449` : un nombre passé là où
  ioredis attend une chaîne).

**État des suites** (base locale ; suite Odoo non relancée, aucun code Odoo touché) : `npm test` —
contrats 157, temps réel 312, paquets et apps verts ; intégration (`test/`, contre la pile locale
déjà passée à 8 km) 109/111, les deux rouges étant `config/app-names.test.ts`, connus depuis le
1er décembre ; les deux vérifications de `docs/contracts/` OK ; `make lint` vert (avertissement
antérieur dans `packages/maps/src/routing.ts`). Pas encore déployé sur le serveur de dev : en
attente du push (puis `git pull`, build et redémarrage pm2 du service temps réel).

**Déployé sur le serveur de dev** (8 décembre au soir, après le push) : `348bfc7` → `61b58a0`,
arbre propre avant `git pull`. Sauvegarde `/var/lib/babana/backups/20261208-2034-before-update/`
(base relue par `pg_restore -l`, et magasin de fichiers). `npm ci`, build des contrats et du service
temps réel (`default(8000)` dans le `dist`), `pm2 reload babana-realtime`, redémarrage d'Odoo.
**Sans `-u babana`** : le code Odoo de la période (`controllers/ride.py`, une méthode dans
`babana_ride_state.py`) n'ajoute ni champ, ni donnée, ni vue — un redémarrage suffit, et la mise à
jour en cascade des modules du site (pages légales publiques) est évitée. Vérifié : santé Odoo et
temps réel à 200, back-office et site public à 200, aucune erreur au journal depuis le
redémarrage (un refus de connexion du temps réel vers Odoo pendant le redémarrage, sans suite).
Effet pour les testeurs : motos proches à 8 km et nouvelle commande qui remplace une course sans
chauffeur (SUPERSEDE-UNBOOKED), sans nouvelle version de l'app.

## 9 décembre — activation du chauffeur testeur 10 (serveur de dev)

À la demande du maître d'ouvrage (« valider le nouveau compte chauffeur, ajouter 5 000 ») : le
chauffeur 10 (+237655427049), inscrit à 07 h 01 UTC, personne n'ayant touché au dossier avant.
- Moto `LT 9105 TB` créée (mêmes caractéristiques que celles du 8 décembre) et affectée.
- Pièces : deux pièces d'identité et deux photos de profil envoyées, **aucun permis** — l'app n'en
  a jamais envoyé (aucun refus au journal). La plus récente de chaque type est vérifiée ; les deux
  doublons plus anciens restent « en attente ».
- **Approuvé sans permis**, par le même chemin que les dossiers 7 et 8 la veille (écritures
  d'`action_approve` moins le contrôle des pièces, motif au fil du dossier). Fiche employé
  « Testeur 7049 ».
- Recharge de 5 000 FCFA, reçu `TEST`. Reste le selfie, pris dans l'app.

## 9 décembre au soir — activation du chauffeur testeur 11 (serveur de dev)

Même demande : le chauffeur 11 (+237699767767), inscrit à 17 h 24 UTC, personne n'ayant touché au
dossier avant. Moto `LT 9106 TB` créée et affectée ; ses trois pièces (une de chaque, fichiers
présents, permis valable jusqu'au 27 avril 2027) vérifiées ; **approbation normale** par
`action_approve`, fiche employé « Testeur 7767 » ; recharge de 5 000 FCFA, reçu `TEST`. Reste le
selfie, pris dans l'app.

## 11 décembre — bundles version 5 (création de course « comme Yango »)

À la demande du maître d'ouvrage (« version 5 avec les derniers changements, OSM et Photon ») :
`dist/android/babana-client-5.aab` et `babana-driver-5.aab`, `versionCode` 5, `1.4`, depuis
`a6bd218`, recette OpenStreetMap seul de `docs/play-store.md` (tuiles OSM, recherche et repères
Photon, itinéraire OSRM). Détail des changements : `RIDE-CREATION-2026-12-10.md`.
- Ce qu'apporte la version : accueil carte + « Où allez-vous ? », écran « Votre trajet » (départ et
  arrivée l'un sous l'autre, recherche, « Votre position », « Choisir sur la carte », destinations
  récentes), estimation avec trajet sur la carte, une seule gamme, « Commander » sous le montant,
  détail du prix dessous, plus de champ repère ; localisation allumée en un geste dans les deux
  apps (fenêtre des services Google).
- `make android-bundles` vert : bundle JS régénéré pour chaque app, hôte `api.babana.dev`,
  signatures des clés d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur).
- Vérifié en plus dans les bundles : `photon.komoot.io`, `tile.openstreetmap.org`,
  `router.project-osrm.org`, `wss://api.babana.dev/rt/ws`, `BabanaLocationSettings` ; aucune
  adresse de recherche ou de géocodage Google ; côté Babana, les textes « Votre trajet », « Valider
  ce point », « D’où partez-vous ? », « Détail du prix », et plus « Un repère pour le chauffeur ».
  Manifeste de release : `versionCode` 5, `versionName` 1.4 pour les deux.
- Serveur de dev : aucun déploiement nécessaire. Il est sur `61b58a0`, et rien n'a changé depuis
  sous `services/` ni dans `@babana/contracts` ; la commande garde le même contrat (`pickupNote`
  facultatif, simplement plus envoyé).
- Suites : Client 282 et Chauffeur 518 tests verts avant le build. `make test` non relancé en
  entier (reliquats Redis locaux des scénarios de concurrence, effacement en attente d'accord).
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec
  l'app de débogage, mêmes réglages OSM et Photon, contre la pile locale.
- Reste au maître d'ouvrage : téléverser les deux `.aab`, release v5 sur la piste « Alpha », envoi
  en examen.

## 13 décembre — bundles version 6 et mise à jour du serveur de dev

À la demande du maître d'ouvrage (« Build the apps version 6 and update the dev server ») :
`dist/android/babana-client-6.aab` et `babana-driver-6.aab`, `versionCode` 6, `1.5`, depuis
`e15dc8d`, même recette OpenStreetMap seul que la version 5 (tuiles OSM, recherche Photon,
itinéraire OSRM).

**Ce qu'apporte la version** (depuis la version 5, `a6bd218`) : thème clair par défaut
(`THEME-LIGHT-DEFAULT`) ; position du chauffeur lue en continu, moto grise hors ligne, localisation
rallumée prise aussitôt, réouverture sur la dernière position (`DRIVER-POSITION`) ; nom demandé
après le code à un nouveau compte client (`CLIENT-NAME`) ; photo de profil changée par le client
(tout de suite) et par le chauffeur (validée par l'agence), montrée pendant la course, pas de course
sans photo validée (`PROFILE-PHOTO`). L'app Client gagne un module natif (`react-native-image-picker`
8.2.1). « Appeler le client » sur le numéro vérifié (`CLIENT-PHONE`) est côté serveur : en vigueur
dès la mise à jour du serveur, quelle que soit la version de l'app.

- `make android-bundles` vert : bundle JS refait pour chaque app, hôte `api.babana.dev`, clés
  d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur, les mêmes qu'en version 5).
- Vérifié dans les bundles : `versionCode` 6 / `1.5` (manifestes de release) ; `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, `wss://api.babana.dev/rt/ws` ; aucune adresse
  Google de recherche ou de géocodage, ni `localhost` ni `10.0.2.2` ; `/api/v1/me/photo` et
  `/api/v1/rides/{id}/client-photo` dans les deux ; Client : « Ajouter une photo », « Choisir dans la
  galerie », « Comment vous appelez-vous » ; Chauffeur : « Ma photo de profil », « Appeler le client »,
  la note de photo en attente (chaîne UTF-16 du bytecode Hermes) ; le sélecteur natif dans le code
  des deux apps.
- Suites avant le build : Client 323, Chauffeur 560, contrats 171, `@babana/api-client` 111, Odoo
  1314 (dernier changement d'app : `2f21f36` ; `e15dc8d` ne touche que le serveur).
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec les
  apps de débogage, mêmes réglages OSM et Photon, contre la pile locale.

**Serveur de dev, `61b58a0` → `e15dc8d`** (13 décembre, 08:09–08:26 heure du serveur) :
- Sauvegarde avant mise à jour : `/var/lib/babana/backups/20261213-0809-before-update/` (base, 489
  tables ; filestore, 942 fichiers ; relue).
- Aucune course en cours (trois demandes `requested` de 1 à 4 jours, laissées telles quelles) ;
  arbre du serveur propre avant `git pull`.
- `-u babana` : **le premier passage a échoué** (`column res_partner.babana_photo_key does not
  exist` — une lecture du partenaire 2 avant la création des colonnes de `babana` ; transaction
  annulée, colonne absente, rien d'écrit) ; **le même passage relancé a réussi** (34 s, aucune
  erreur). Cause non reproduite. Le service n'a été redémarré qu'une fois la colonne créée.
- `babana-odoo` redémarré sans erreur ; `npm ci`, contrats et temps réel reconstruits,
  `babana-realtime` rechargé (en ligne). Pages publiques `cgu`, `politique-de-confidentialite`,
  `suppression-compte` identiques avant et après (le `-u` recharge les modules du site).
- Vérifié : `POST /me/photo`, `POST /me/name`, `GET /rides/{id}/client-photo` existent (401 sans
  jeton) ; connexion par code avec la cliente de démonstration : `GET /me` porte `nameRequired`
  (faux) et `photoUrl` ; course inconnue → `RIDE_NOT_FOUND` ; déconnexion. (Un premier essai de ce
  script a laissé une session ouverte sur ce compte de démonstration ; elle expirera.)

**Effets sur les données du serveur de dev** (lus avant la mise à jour) :
- **7 des 11 chauffeurs approuvés n'ont pas de photo validée** : ils ne peuvent plus passer en ligne
  (`PROFILE_PHOTO_REQUIRED`), avec toute version de l'app, jusqu'à ce que l'agence en valide une —
  un seul a une photo en attente. Aucun n'était en ligne.
- 10 comptes clients portent encore leur numéro pour nom : la version 6 leur demandera leur nom.
- Recherche de lieux : l'instance publique de Photon refuse notre adresse au Cameroun (diagnostic
  dans `PROFILE-PHOTO-2026-12-13.md`) — les testeurs sur le même réseau verront « Recherche
  indisponible ». Relais par notre serveur ou Photon hébergé : à décider.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v6 sur la piste « Alpha », envoi en
examen ; faire valider à l'agence les photos des chauffeurs de test.

## 13 décembre — bundles version 7 (position sans attendre les satellites)

À la suite de `GPS-FUSED-2026-12-13.md` (le maître d'ouvrage : « Go on with the fix ») :
`dist/android/babana-client-7.aab` et `babana-driver-7.aab`, `versionCode` 7, `1.6`, depuis
`7a0125f`, même recette OpenStreetMap seul (tuiles OSM, recherche Photon, itinéraire OSRM).

**Ce qu'apporte la version** (depuis la version 6) : les deux apps lisent la position combinée des
services Google (Wi-Fi, antennes, GPS) au lieu du seul GPS — un nouveau module natif par app
(`BabanaFusedLocation`) ; le client reprend une position de moins d'une minute ; l'accueil du
chauffeur dit « Position imprécise · ± 800 m » sans rien bloquer.

- `make android-bundles` vert : bundle JS refait pour chaque app, hôte `api.babana.dev`, clés
  d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur, les mêmes qu'en version 6).
- Vérifié dans les bundles : `versionCode` 7 / `1.6` (manifestes de release) ; `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, `wss://api.babana.dev/rt/ws` ; aucune adresse
  Google de recherche ou de géocodage, ni `10.0.2.2` (un seul `localhost` : l'adresse de base de la
  vue web de la carte OSM, `MapView.tsx`, déjà en version 6) ; `BabanaFusedLocation` dans le JS et
  `FusedLocationModule` dans le code natif des deux apps ; Chauffeur : « Position imprécise »
  (chaîne UTF-16 du bytecode Hermes).
- Suites avant le build : temps réel 316, Client 329, Chauffeur 572.
- **Ordre** : serveur de dev d'abord (le seuil de 150 m y refuse encore les positions imprécises
  tant qu'il n'est pas à jour), puis les bundles sur la piste de test.
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec les
  apps de débogage, mêmes réglages OSM et Photon, contre la pile locale.

## 17 décembre — serveur de dev et bundles version 8 (messagerie de course)

À la demande du maître d'ouvrage (« deploy server and build the apps »), après
`RIDE-CHAT-2026-12-17.md` (messagerie de course, essai sur émulateurs, compléments D54 / L8-02).

**Serveur de dev, `efbedc6` → `2c43090`** (17 décembre, 10:41–10:44 heure du serveur) :
- Sauvegarde avant mise à jour : `/var/lib/babana/backups/20261217-1041-before-update/` (base,
  489 tables ; filestore, 496 fichiers, l'archive identique au disque ; relue).
- Aucune course en cours : une course `assigned` immobile depuis le 15 décembre, cinq demandes
  `requested` ; laissées telles quelles. Arbre du serveur propre avant `git pull`.
- `-u babana` réussi du premier coup (46 s) : table `babana_ride_message`, règle
  `babana_ride_message_rule_mobile`, droits portail et administrateur présents en base. Seul
  avertissement : `babana.website.submission.limit` sans droit d'accès, dans
  `babana_website_intake` (module du serveur, hors dépôt).
- `babana-odoo` redémarré sans erreur ; contrats et temps réel reconstruits (pas de changement
  du fichier de verrouillage, donc pas de `npm ci`), `babana-realtime` rechargé avec
  `--env-file=/etc/babana/babana.env`, route `/internal/rides/chat` présente.
- Pages publiques `cgu`, `politique-de-confidentialite`, `suppression-compte` identiques avant et
  après le `-u` (même taille ; seule différence, le jeton CSRF propre à chaque requête).
- Vérifié de l'extérieur : `/rt/health` 200 ; `GET`/`POST /api/v1/rides/{id}/chat` et
  `POST …/chat/read` existent (401 sans jeton) ; connexion par code avec la cliente de
  démonstration, conversation d'une course inconnue → 404 `RIDE_NOT_FOUND` (lecture au nom de
  l'appelant), déconnexion (`revoked`).

**Bundles version 8** : `dist/android/babana-client-8.aab` et `babana-driver-8.aab`, `versionCode` 8,
`1.7`, depuis `2c43090`, même recette OpenStreetMap seul (tuiles OSM, recherche Photon, itinéraire
OSRM).

**Ce qu'apporte la version** (depuis la version 7) : la messagerie de course dans les deux apps —
conversation conservée, messages rapides, indicateur de saisie, badge de messages non lus,
bandeau « Nouveau message · Ouvrir », lecture seule dans l'historique ; le chauffeur n'écrit qu'à
l'arrêt.

- `make android-bundles` vert : bundle JS refait pour chaque app, hôte `api.babana.dev`, clés
  d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur, les mêmes qu'en version 7).
- Vérifié dans les bundles : `versionCode` 8 / `1.7` (manifestes de release) ; `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, `wss://api.babana.dev/rt/ws` ; aucune adresse
  Google de recherche ou de géocodage, ni `10.0.2.2` (un seul `localhost` : `https://localhost/`,
  l'adresse de base de la vue web de la carte OSM, comme en version 7) ; `/chat/read`,
  `chat.updated`, `chat.typing`, `unreadOnly` dans les deux ; « Arrêtez-vous pour écrire. »,
  « Nouveau message · Ouvrir » (UTF-16 du bytecode Hermes), « Conversation en lecture seule »,
  « Aucun message pour le moment ».
- Suites avant le build (17 décembre) : Odoo 1 329, Client 329, Chauffeur 580, temps réel 316,
  contrats 180, `@babana/api-client` 111, `@babana/maps` 163 ; intégration 115 sur 117 (les deux
  tests du nom sur l'écran de lancement iOS, écart de `RIDE-CHAT-2026-12-17.md`, sans effet sur
  Android).
- **Les deux apps doivent être à jour** : une version 7 parle encore l'ancien `chat.send`, dont les
  messages n'entrent pas dans la conversation conservée (`docs/ride-chat.md`).
- **Pas de notification système en arrière-plan sur le serveur de dev** : `PUSH_PROVIDER=console`,
  aucun projet FCM configuré. Les testeurs voient le badge et le bandeau, app ouverte ; la
  notification Android d'un message attend FCM.
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec les
  apps de débogage, mêmes réglages qu'en local (Google), contre la pile locale.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v8 sur la piste de test, envoi en
examen.

## 17 décembre, après-midi — prix validé sur le serveur de dev, bundles version 8 refaits

À la demande du maître d'ouvrage (« Rebuild the apps and update the server »), après
`FIXED-PRICE-2026-12-17.md` (le client paie le prix qu'il a validé).

**Serveur de dev, `2c43090` → `f146fb8`** (17 décembre, 13:36–13:38 heure du serveur) :
- Sauvegarde : `/var/lib/babana/backups/20261217-1336-before-update/` (base, 490 tables ;
  filestore, 496 fichiers, l'archive identique au disque ; relue). Aucune course en cours (les
  mêmes `assigned` du 15 et cinq `requested`). Arbre propre avant `git pull`.
- `-u babana` : **le premier passage a échoué** — une tâche planifiée de `babana` tournait à ce
  moment, `data/cron.xml` n'a pas pu la réécrire (« This cron task is currently being executed »,
  `SerializationFailure`), transaction annulée ; **le même passage relancé a réussi** (37 s).
  `babana-odoo` redémarré ensuite seulement, sans erreur. Temps réel, contrats, verrouillage :
  inchangés depuis `2c43090`, rien reconstruit.
- Réglage « Prix final » non posé en base : la valeur par défaut, « Prix validé par le client »,
  s'applique. La grille du serveur facture encore l'attente à 30 FCFA/min : sans effet sur les
  courses commandées désormais (prix validé), à mettre à zéro comme prévu par le maître
  d'ouvrage si le recalcul revient un jour.
- Vérifié de l'extérieur : connexion par code avec la cliente de démonstration, estimation de
  575 FCFA ; en base, l'estimation porte la règle gelée `quoted` ; déconnexion (`revoked`). Pages
  publiques `cgu`, `politique-de-confidentialite`, `suppression-compte` identiques (seul le jeton
  CSRF diffère). Les courses commandées avant 13:38 finissent sous le recalcul.

**Bundles version 8, refaits depuis `f146fb8`** (le maître d'ouvrage : « Build it as version 8,
since v8 was not published ») : `dist/android/babana-client-8.aab` et `babana-driver-8.aab`,
`versionCode` 8, `1.7`, même recette OpenStreetMap seul. Un build version 9 lancé d'abord a été
arrêté ; le `.aab` client 9 qu'il avait déjà produit a été supprimé, rien n'a été envoyé.
- Les `.aab` version 8 du matin n'étaient plus dans `dist/android` avant ce build (rien dans le
  dépôt ne les supprime) ; remplacés par ceux-ci.
- `make android-bundles` vert : bundle JS refait pour chaque app, hôte `api.babana.dev`, clés
  d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur).
- Vérifié : `versionCode` 8 / `1.7` ; mêmes adresses qu'au matin (OSM, Photon, OSRM,
  `wss://api.babana.dev/rt/ws`), aucune adresse Google de recherche ou de géocodage, ni
  `10.0.2.2` ; messagerie présente. **Le JS des deux apps est identique, octet pour octet, à celui
  des bundles du matin** : aucun changement d'app depuis `2c43090`, le prix validé est côté
  serveur et vaut quelle que soit la version de l'app.
- Suites : Odoo 1 343 sans échec, intégration 115 sur 117 (l'écart de l'écran de lancement iOS).

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v8 sur la piste de test, envoi en
examen.

## 18 décembre — validation du chauffeur testeur 12 (serveur de dev)

Demande : « validate all pending driver accounts ». Un seul dossier en attente sur le serveur de
dev : le chauffeur 12 (+237697610670), inscrit le 18 décembre à 7 h 09 UTC, personne n'ayant
touché au dossier avant. Moto `LT 9107 TB` créée et affectée ; ses trois pièces (une de chaque,
fichiers présents, permis valable jusqu'au 12 décembre 2028) vérifiées sans être regardées ;
**approbation normale** par `action_approve`, fiche employé « Testeur 0670 ». Puis, à la demande,
recharge de 5 000 FCFA, reçu `TEST`. Reste le selfie, pris dans l'app. Plus aucun dossier en
attente (12 approuvés).

## 19 décembre — serveur de dev et bundles version 9

À la demande du maître d'ouvrage (« build v 9 and update the backend »), après
`DRIVER-SIGNUP-2026-12-18.md`, `EDGE-TO-EDGE-2026-12-18.md` et `MAP-CACHE-2026-12-18.md`.

**Serveur de dev, `f146fb8` → `e14efc6`** (19 décembre, 07:55–07:56 heure du serveur) :
- Sauvegarde : `/var/lib/babana/backups/20261219-0755-before-update/` (base, 490 tables ;
  filestore, 502 fichiers, l'archive identique au disque ; relue). Aucune course en cours (la même
  `assigned` du 15 et trois `requested` du 15). Arbre propre avant `git pull`.
- **Sans `-u babana`** : le code Odoo de la période (refus `ACCOUNT_IS_CLIENT` dans `res_users.py`,
  `controllers/otp.py`, `controllers/auth.py`) n'ajoute ni champ, ni donnée, ni vue ; redémarrage
  de `babana-odoo` seul, sans erreur. Temps réel non touché (il n'utilise pas le catalogue
  d'erreurs ; le verrouillage ne change que pour `@babana/ui`).
- Vérifié de l'extérieur : code demandé puis vérifié en `role: driver` avec le numéro d'un des
  trois testeurs bloqués (…6312, compte client) → **409 `ACCOUNT_IS_CLIENT`**, aucun chauffeur
  créé. Connexion d'un vrai chauffeur non essayée (elle fermerait la session du testeur sur son
  téléphone) ; couverte par les tests.

**Bundles version 9** : `dist/android/babana-client-9.aab` et `babana-driver-9.aab`, `versionCode` 9,
`1.8`, depuis `e14efc6`, même recette OpenStreetMap seul (tuiles OSM, recherche Photon, itinéraire
OSRM).

**Ce qu'apporte la version** (depuis la version 8) : numéro d'un compte client refusé dans Babana
Pro avec une phrase claire, session client déjà ouverte fermée au démarrage (`DRIVER-SIGNUP`) ;
apps entre la barre d'état et la barre de navigation sur Android 15 et plus, clavier qui ne cache
plus les champs (`EDGE-TO-EDGE`) ; tuiles de la carte gardées sur le téléphone, recherche de lieu
gardée en mémoire (`MAP-CACHE`).

- `make android-bundles` vert : bundle JS refait pour chaque app, hôte `api.babana.dev`, clés
  d'envoi (SHA-1 `FD:2B:…:F7:A3` client, `8C:D1:…:11:B7` chauffeur, les mêmes qu'en version 8).
  Babana Pro a mis 1 h 05 (client : 3 min 32 s) ; cause non relevée, le journal ne porte pas
  d'heure ; build réussi et vérifié.
- Vérifié dans les bundles : `versionCode` 9 / `1.8` (manifestes de release) ; `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, `wss://api.babana.dev/rt/ws` ; ni
  `10.0.2.2` ni `maps.googleapis.com` ; `ACCOUNT_IS_CLIENT` et sa phrase, le cache de tuiles
  (`babana-tiles`, `babanaTileLoader`) dans les deux ; `IS_EDGE_TO_EDGE_ENABLED = true` dans les
  deux builds de release.
- Suites (18 décembre, sur le code des apps de ce build) : Odoo 1 345 / 0, JS verts, temps réel
  316 / 316, intégration 115 sur 117 (écart connu de l'écran de lancement iOS) ; lint et typecheck
  verts.
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec les
  apps de débogage, contre la pile locale ; ni vrai téléphone Android 15, ni thème sombre.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v9 sur la piste de test, envoi en
examen.

## 21 décembre — serveur de dev et bundles version 10

À la demande du maître d'ouvrage (« update the dev server and build the apps »), après la fin du
lot 4 (`I18N-EN-2026-12-20.md`, `TRAINING-2026-12-21.md`).

**Serveur de dev, `497d80d` → `34506d2`** (21 décembre, 08:38–08:40 heure du serveur) :
- Sauvegarde : `/var/lib/babana/backups/20261221-0838-before-update/` (base 6,6 Mo, filestore
  5,4 Mo). Arbre propre avant `git pull`.
- `-u babana` passé du premier coup (nouveau modèle `babana.training.card`, champs anglais de la
  FAQ) ; `babana-odoo` redémarré ; contrats et temps réel reconstruits, `pm2 reload`. Pas de
  `npm ci` (verrouillage inchangé).
- Vérifié : temps réel `/rt/health` 200 ; `GET /api/v1/drivers/me/training` répond (401 sans
  jeton) ; six fiches installées avec leur anglais, douze questions de FAQ avec leur anglais ;
  pages légales identiques avant et après (la mise à jour recharge les modules du site).

**Bundles version 10** : `dist/android/babana-client-10.aab` et `babana-driver-10.aab`,
`versionCode` 10, `1.9`, depuis `34506d2`, même recette OpenStreetMap seul. Premier essai refusé
par le script : `BABANA_PRIVACY_URL` et `BABANA_TERMS_URL` sont exigées depuis SETTINGS et
manquaient à la recette de `docs/play-store.md` (corrigée).

**Ce qu'apporte la version** (depuis la version 9) : Paramètres dans les deux apps (apparence,
langue, cache de la carte, pages légales, version ; côté chauffeur sonnerie, revenus masqués,
bulle) ; profils réorganisés, Ma moto, Résolution de problèmes, Mes documents, Aide ; suppression
de compte ; adresses favorites, casque, contacts de confiance, vérification de course ; **l'anglais**
dans les deux apps ; « Se former » dans Babana Pro.

- Vérifié dans les bundles : `versionCode` 10 / `1.9` ; `api.babana.dev`,
  `wss://api.babana.dev/rt/ws`, `photon.komoot.io`, `tile.openstreetmap.org`,
  `router.project-osrm.org`, les deux pages légales ; ni `10.0.2.2` ni `maps.googleapis.com` ;
  « Se former » et son anglais dans Babana Pro. Clés d'envoi vérifiées par le script.
- Suites (21 décembre) : Odoo 1 451 / 0 sur base fraîche (+ TestInvoice 19 / 0), chauffeur
  647 / 647, client 384 / 384, lint et typecheck verts.
- **Non fait** : installer ces bundles de release sur un appareil — les écrans ont été vus avec les
  apps de débogage, contre la pile locale.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v10 sur la piste de test, envoi en
examen.

## 24 décembre — serveur de dev et bundles version 11

À la demande du maître d'ouvrage (« Build the apps and update the devserver »).

**Serveur de dev, `34506d2` → `d7b0f8a`** (24 décembre, 09:09–09:2x heure du serveur) :
- Sauvegarde : `/var/lib/babana/backups/20261224-0909-before-update/` (base 6,6 Mo, filestore
  5,5 Mo). Arbre propre avant `git pull`.
- `-u babana` : premier essai refusé sur `data/cron.xml:25` (« This cron task is currently being
  executed », annulé proprement) — quatrième fois de suite ; relancé sans redémarrage, passé en
  48 s. Colonnes `passenger_name` / `passenger_phone` vérifiées, puis `babana-odoo` redémarré.
- `npm ci` (verrouillage changé par MOTION), contrats et temps réel reconstruits, `pm2 reload`
  (arguments `--env-file` conservés).
- Vérifié : `/rt/health` 200 ; `GET /api/v1/rides/{id}/passenger` répond (401 sans jeton).
- Pages légales : la somme du HTML change à chaque requête (jeton CSRF), elle ne prouve donc rien.
  Comparé à la place les 2 014 vues de la base, avant (table restaurée de la sauvegarde dans une base
  temporaire, supprimée ensuite) et après : toutes identiques, dont `/politique-de-confidentialite`
  (vue 1962) et `/cgu` (vue 1965).

**Bundles version 11** : `dist/android/babana-client-11.aab` et `babana-driver-11.aab`,
`versionCode` 11, `1.10`, depuis `d7b0f8a`, même recette OpenStreetMap seul (Photon répond de
nouveau ; il refusait les connexions le 22 décembre).

**Ce qu'apporte la version** (depuis la version 10) : animations d'entrée revenues (`Appear`,
MOTION) ; **course pour un tiers** dans Babana Client et appel du passager dans Babana Pro
(`c1db239`). Cette dernière n'a ni spécification ni décision et garde des libellés écrits pour un
client qui monte lui-même (`THIRD-PARTY-2026-12-23.md`) : à arbitrer avant de l'envoyer aux
testeurs, ou à envoyer en le sachant.

- Vérifié dans les bundles : `api.babana.dev`, `wss://api.babana.dev/rt/ws`, `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, les deux pages légales ; ni `10.0.2.2` ni
  `maps.googleapis.com` ; `1.10` dans le manifeste ; client : sélecteur « Pour quelqu'un d'autre »,
  « Choisir dans les contacts », route `ridePassenger`, module natif `PassengerContacts` ; chauffeur :
  « Appeler le passager ». Clés d'envoi vérifiées par le script.
- **Non fait** : installer ces bundles de release sur un appareil.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v11 sur la piste de test, envoi en
examen.

## 27 décembre — serveur de dev et bundles version 12

À la demande du maître d'ouvrage (« build the app bundles and update the server if any update is
needed »).

**Serveur de dev, `d7b0f8a` → `9fba196`** : aucune mise à jour de service nécessaire. Les neuf
commits ne touchent ni `services/`, ni `packages/contracts`, ni `infra/` (apps, `@babana/ui`,
`@babana/maps`, docs, tests). Le verrouillage change, mais pour les deux dépendances des apps
seulement (`@gorhom/bottom-sheet`, `react-native-gesture-handler`). Arbre propre avant le
`git pull --ff-only`. Ni sauvegarde, ni `-u babana`, ni `npm ci`, ni redémarrage ; `/rt/health`
200, `babana-odoo` actif.

**Bundles version 12** : `dist/android/babana-client-12.aab` et `babana-driver-12.aab`,
`versionCode` 12, `1.11`, depuis `9fba196`, même recette OpenStreetMap seul. Le Chauffeur a mis
1 h 19 : premier build de release avec le module natif de `react-native-gesture-handler`, compilé
pour les quatre architectures.

**Ce qu'apporte la version** (depuis la version 11) : feuilles qu'on baisse au doigt
(SLIDING-SHEETS : accueil, commande, attente, suivi du Client ; accueil du Chauffeur, ligne
Priorité · Encaissé effacée feuille baissée) ; parcours « Pour quelqu'un d'autre » repris
(THIRD-PARTY : barre Commander fixe, « Qui monte sur la moto ? », départ pris à « Maison » sans
GPS, icône espèces retirée). **Nouveau module natif** dans les deux apps : une mise à jour par le
store est nécessaire, aucune mise à jour du seul JS ne suffirait.

- Vérifié dans les bundles : `api.babana.dev`, `wss://api.babana.dev/rt/ws`, `photon.komoot.io`,
  `tile.openstreetmap.org`, `router.project-osrm.org`, les deux pages légales ; ni `10.0.2.2` ni
  `maps.googleapis.com` ; `1.11` dans le manifeste ; bibliothèques natives de gesture-handler
  présentes ; « Agrandir le panneau » dans les deux, « Qui monte sur la moto ? » dans le Client.
  Clés d'envoi vérifiées par le script.
- **Non fait** : installer ces bundles de release sur un appareil.

Reste au maître d'ouvrage : téléverser les deux `.aab`, release v12 sur la piste de test, envoi en
examen.

## 27 décembre — images de la fiche Babana (Client), refaites pour le test ouvert

À la demande du maître d'ouvrage (« images from the final design », Client seulement, sans image
du Chauffeur). Les captures du 3 décembre montraient l'ancien thème sombre ; les nouvelles sont des
écrans réels de l'app actuelle (thème clair teal, carte OpenStreetMap comme les builds Play), pas
des maquettes Stitch : Play demande des captures fidèles à l'app.

Dossier `../captures/client-v12/` (à côté du dépôt, comme les précédentes, non suivi) :
- `client-feature-1024x500.png` : bannière, logo blanc, « Le moto-taxi de Douala », deux écrans
  (estimation, suivi). Plus de photo générée : la déclaration IA de la bannière devient caduque.
- `client-shot-1-home` … `6-suivi` (1080×1920) : accueil, prix, trajet (panneau baissé), course
  pour un proche, recherche, suivi du chauffeur. Titre et sous-titre en français sur le dégradé
  du logo (#17AEAF → #058B8C), écran sans barre d'état ni barre de navigation.

Écrans pris sur emulator-5556, pile locale, course de test commandée puis annulée (chauffeur démo
sur emulator-5554, accepté par le maître d'ouvrage). L'AVD n'avait plus de DNS (recherche
« indisponible », départ affiché en coordonnées) : DNS privé `dns.google` posé dans les réglages
de l'émulateur (`private_dns_mode hostname`), laissé en place.

Reste au maître d'ouvrage : téléverser bannière et captures dans la fiche principale de Babana,
retirer les quatre anciennes, et revoir la description longue (« motos électriques », « casque
fourni », « Douala uniquement ») avant l'ouverture.
