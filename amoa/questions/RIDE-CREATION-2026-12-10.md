# RIDE-CREATION — départ et arrivée « comme Yango », localisation en un geste (10 décembre 2026)

Demande du maître d'ouvrage, après analyse de la vidéo de Yango
(`code/docs/ux/yango-ride-creation-reference.md`) :

1. « La localisation en un geste, dans les deux apps. »
2. « Oubliez la règle de L6-06 : les testeurs sont tous agacés par ce parcours. »
3. « Fusionnez l'accueil et l'estimation si besoin : le client choisit le départ et l'arrivée
   dans le même style que Yango. »

## Écart levé par décision — L6-06, « le premier moyen est prioritaire »

La spécification L6-06 demande que la carte sous réticule soit « le chemin le plus court, la
recherche textuelle un complément ». Le maître d'ouvrage lève cette priorité (point 2 ci-dessus).
La spécification n'est pas réécrite ici ; **je propose D-suivant** : *« Le client désigne son départ
et son arrivée sur un écran de champs empilés (« Votre trajet ») : le départ pré-rempli par la
position du téléphone, l'arrivée par recherche, destination récente ou carte. La carte sous
réticule reste disponible derrière « Carte » / « Choisir sur la carte » ; elle n'est plus le
premier geste. »*

Ce qui reste de L6-06, inchangé :
- le critère 2 tient toujours — la carte est atteignable sans rien taper (« Choisir sur la
  carte », deux gestes depuis l'accueil) ;
- le libellé du géocodage inverse garde « vers <repère> » (précision du 23 août) — Yango affiche le
  nom seul, nous non ;
- les causes d'échec de la localisation restent distinctes (une quatrième s'ajoute,
  `location-disabled`) ;
- motos proches en direct, accusé de réception refusé, révélation des motos (7 décembre) : intacts.

## Fait

**Localisation en un geste (les deux apps).** Un module natif par app,
`android/.../location/LocationSettingsModule.kt` (`NativeModules.BabanaLocationSettings`) : la
fenêtre des services Google (`SettingsClient`, `ResolvableApiException`) qui allume la localisation
sans quitter l'app. Réponse : `enabled`, `denied`, ou `unavailable` (pas de services Google, pas
d'activité) — seul ce dernier cas mène aux réglages du système, et seulement sur un geste.
`play-services-location:21.3.0` est déclaré dans les deux `app/build.gradle` : **aucune dépendance
nouvelle** dans l'APK, c'est la version que `react-native-maps` y mettait déjà ; la déclaration
permet seulement au code de l'app de compiler contre elle.
- Client (`src/location.ts`) : permission, puis la fenêtre, puis le relevé — à l'ouverture de
  l'accueil, sur « Activer », sur « ma position » et sur « Votre position ». Refus définitif de la
  permission : les réglages de l'app, seulement sur un geste.
- Chauffeur (`src/onlineReadiness.ts`) : « Activer la localisation » (Pour passer en ligne) ouvre
  la fenêtre au lieu des réglages ; refusée, le chauffeur reste où il est.

**Parcours Client.**
- *Accueil* (`HomeScreen`) : la carte (épingle du départ, motos proches), « Où allez-vous ? », le
  départ rappelé (touchable), les destinations récentes en lignes. Plus de réticule ni de
  « Suivant ». Position inconnue : la carte « Nous ne savons pas où vous êtes » avec « Saisir une
  adresse » et « Activer ». Bouton « ma position ». Une destination récente, départ connu, ouvre
  directement l'estimation (un geste).
- *Votre trajet* (`TripScreen`, nouvelle route `Trip`) : départ, arrêts et arrivée l'un sous
  l'autre. Avant toute saisie : « Votre position » (départ seulement), « Choisir sur la carte »,
  les destinations récentes ; dès trois lettres, les lieux trouvés avec leur adresse et une
  distance à vol d'oiseau arrondie (« ≈ 6.8 km »). Choisir un lieu suffit : départ et arrivée
  connus, l'estimation s'ouvre (`popTo('Quote')` — retour à l'estimation si l'on vient d'elle,
  sinon elle remplace cet écran). « Carte » : la carte sous réticule de l'ancien accueil, « Valider
  ce point » ; « retour » pendant la carte ramène à la liste.
- *Estimation = écran du trajet* (`QuoteScreen`) : la carte en haut (points + itinéraire OSRM,
  `fetchRoute`, déjà configuré dans l'app Client), puis les points touchables (chacun rouvre
  « Votre trajet » sur lui), « + Arrêt », ↑ ↓ ✕ des arrêts, et le reste inchangé — gamme, montant,
  **détail décomposé toujours visible** (L6-07, D20), repère, « Commander ». De nouveaux points
  relancent l'estimation et l'itinéraire. Aucune règle métier dans l'app (invariant 3) : le prix
  reste celui du serveur, une gamme à la fois comme avant.
- Paquets : `usePlaceSearch` extrait de `PlaceSearchField` (`@babana/ui`, même temporisation,
  partagé), `PlaceResult.address` facultatif (`@babana/maps`, l'adresse que Google rendait déjà
  dans le masque payé).

## Vu sur les émulateurs (10 décembre, client emulator-5554, chauffeur emulator-5556)

- Client, localisation coupée : la fenêtre Google à l'ouverture ; « Non merci » → carte « Nous ne
  savons pas où vous êtes » ; « Activer » → la fenêtre → OK → départ « vers Carrefour
  Bonamoussadi ».
- **Défaut trouvé et corrigé en le voyant** : juste après « OK », le premier relevé échouait
  (« Position indisponible ») — le même défaut que Yango dans la vidéo. La localisation fraîchement
  allumée n'a pas encore de fournisseur prêt. Correctif : quand la fenêtre vient de l'allumer, trois
  nouveaux essais espacés de 1,5 s. Test d'abord rouge (un seul essai), puis vert ; revu sur
  l'émulateur, un seul « OK » suffit.
- « Où allez-vous ? » → Votre trajet ; « Akwa » → deux résultats avec adresse et distance ;
  « Akwa Palace » → estimation (1 175 FCFA, détail visible) ; « Départ » → Votre trajet sur le
  départ, texte sélectionné, « Votre position » en tête ; « Choisir sur la carte » → réticule ;
  retour → la liste, puis l'estimation inchangée.
- Chauffeur, localisation coupée : « Pour passer en ligne » → « Activer la localisation » → la
  fenêtre → OK → la ligne disparaît.

**Pas vu** : le fond de carte et le tracé de l'itinéraire. Les APK de cette session ont été
construits sans `GOOGLE_MAPS_API_KEY` (clé du SDK natif, hors dépôt) : la carte du Client est
restée beige ; celle du chauffeur n'affichait que des tuiles en cache. À revoir avec un build qui
porte la clé. La page web n'a pas été ouverte : le bundle (`make client-web`) compile.

## Tests

- Nouveaux : `TripScreen.test.tsx` (14), tests de l'écran du trajet dans `QuoteScreen.test.tsx`
  (7), localisation en un geste dans `location.test.ts` (client, 7) et `onlineReadiness.test.ts`
  (chauffeur, 4 — deux vus rouges sur l'ancien code), `places.test.ts` (adresse en seconde ligne).
- **Retirés avec la décision**, parce que le comportement qu'ils protégeaient n'existe plus sur
  l'accueil : désignation au réticule (critère 2 au sens de l'accueil, couleur du réticule,
  recentrage au toucher de « Départ »/« Arrivée », « Suivant » désactivé), arrêts désignés au
  réticule (déplacés et retestés sur l'estimation et Votre trajet), raccourcis « pendant le choix
  de l'arrivée », et le cas de révélation « carte déjà déplacée vers l'arrivée » (plus de glisser
  sur l'accueil). Remplacés par les tests du nouveau parcours (`HomeScreen.test.tsx`, 30).
- Attente modifiée : `places.test.ts` attendait des résultats sans adresse ; la décision du jour
  ajoute l'adresse.
- `QuoteScreen.test.tsx` : la fausse navigation gagne `isFocused`/`addListener`/`setParams` (l'écran
  porte désormais une carte, donc garde l'affichage allumé — décision du 14 novembre).

**État des suites** (pile locale ; suite Odoo non relancée, aucun code Odoo touché) : `npm test` —
contrats 107, paquets verts, Client 280 (33 fichiers), Chauffeur 518 (59 fichiers) ; `make lint`
vert (avertissement antérieur dans `packages/maps/src/routing.ts`) ; `tsc --noEmit` vert pour
`ui`, `maps`, Client et Chauffeur ; `make client-web` compile. Intégration (`test/`) 106/111 :
les deux `config/app-names.test.ts` connus depuis le 1er décembre, et les trois scénarios de
`concurrency/ride-transitions.test.ts` — « chauffeur inattendu » : le Redis local garde 430
drapeaux `babana:driver:online:*` et 10 membres du pool laissés par des suites interrompues,
autour de (4.05, 9.70), le point même de ces scénarios ; la course part à l'un d'eux. Ces tests
parlent au serveur par HTTP et ce lot ne touche ni serveur, ni contrat, ni service. Le Redis local
n'a pas été vidé sans accord (`make reset` le ferait).

`make secrets-scan` est rouge sur trois fichiers que ce lot ne touche pas
(`amoa/rapport-2026-11-19.md`, `code/docs/firebase.md`,
`models/babana_driver_wallet_request.py:273`) ; aucun fichier de ce lot n'y figure.

## Points ouverts

1. **Délais techniques en dur** : 3 nouveaux essais × 1,5 s après l'allumage, à côté du délai de
   relevé de 10 s déjà en dur dans `location.ts`. Ce sont des réglages de plateforme, pas des
   valeurs métier ; à passer en configuration si l'on veut s'en tenir à la lettre de l'invariant 5.
2. **La recherche n'est pas classée par proximité** : `regionCode: 'cm'` seulement. Places API
   accepte un `locationBias` autour du départ ; c'est un rayon de plus à rendre paramétrable.
3. **Une nouvelle version de l'app est nécessaire** pour les testeurs (module natif). Une version
   sans le module retombe sur les réglages du système, comme avant.
4. `AddStopScreen` (ajout d'un arrêt *pendant* la course) garde l'ancien style, réticule et champ de
   recherche : hors du parcours de création, non demandé.
5. La spécification L6-06 dit toujours « le premier moyen est prioritaire » : à corriger si D-suivant
   est retenu.

## Suite (10 décembre après-midi) — une seule gamme, « Commander » remonté

Demande du maître d'ouvrage : « masquer pour l'instant Standard et Confort, et afficher le détail
du prix après le bouton Commander, pour rendre le bouton plus accessible ».

- **Gamme** : le sélecteur Standard / Confort est retiré de l'estimation ; elle est demandée en
  `standard` (constante `VEHICLE_CLASS` de `QuoteScreen.tsx`). Le serveur cote toujours par gamme :
  remettre le sélecteur, c'est redonner la liste des gammes (version du matin, `4c902de`).
- **Ordre de l'écran** : carte, points, montant (paiement, moto la plus proche, validité), repère,
  « Commander », puis « Détail du prix » — les lignes, un total (le montant du serveur, répété, rien
  de recalculé) et distance · durée.
- **L6-07 / D20** : le détail reste affiché sans rien déplier, mais sous le bouton ; sur un petit
  écran il faut défiler pour le lire. Je propose de consigner cet assouplissement du critère 1
  (« visible sans interaction supplémentaire ») avec D-suivant ci-dessus.
- Vu sur l'émulateur Client (OSM et Photon, la clé Google manquant toujours) : course vers
  Bonapriso, 1 400 FCFA, itinéraire tracé ; « Commander » visible sans défiler sur ce gabarit
  (Pixel 3a), son bas au ras de l'écran ; le détail en dessous, au défilement.
- Un écran rouge « Should have a queue » vu au rechargement à chaud : l'estimation était ouverte
  pendant qu'un `useState` lui était retiré ; le rechargement complet l'efface. Artefact de
  développement, pas un défaut de l'écran.
- Tests : deux nouveaux, vus rouges puis verts (aucune gamme proposée, estimation en `standard` ;
  le montant au-dessus de « Commander », le détail en dessous) ; retiré avec la décision : « le
  changement de gamme relance l'estimation ». Client : 281 tests verts, lint et `tsc` verts.

## Suite — plus de champ « Un repère pour le chauffeur » (10 décembre)

Demande du maître d'ouvrage : retirer le champ, la discussion et l'appel avec le chauffeur, à venir,
permettront au client d'apporter ces précisions.

- Le champ est retiré de l'estimation ; la commande part sans `pickupNote`. Le contrat
  (`POST /rides`, `pickupNote` facultatif), Odoo et l'app Chauffeur (affichage du repère dans la
  proposition) ne changent pas : le remettre ne touche que l'écran.
- « Commander » vient désormais juste sous le montant : vu sur l'émulateur Client (course vers
  Marché Sandaga, 1 025 FCFA), bouton entier à l'écran sans défiler, « Détail du prix » en dessous.
- Tests : un nouveau, vu rouge puis vert (aucun champ « repère », la commande part sans
  `pickupNote`) ; retirés avec la décision : « un repère saisi part avec la commande » et « un
  repère vide n'est pas envoyé ». Client : 280 tests verts, lint et `tsc` verts.

## Correctif — « Valider ce point » sur la carte n'ouvrait pas l'estimation (10 décembre)

Signalé par le maître d'ouvrage : le point choisi sur la carte, départ et arrivée tous deux connus,
ramenait à la liste de « Votre trajet » au lieu d'ouvrir l'estimation.

- Cause : « Valider ce point » repassait l'écran en liste puis quittait (`popTo('Quote')`) dans le
  même geste. Le garde du retour pendant la carte (`beforeRemove`) est appelé tout de suite par le
  navigateur et lisait encore le mode « carte » (le ref n'était mis à jour qu'au rendu suivant) : il
  bloquait le départ et revenait à la liste. Les choix par la liste, « Votre position » et les
  destinations récentes n'étaient pas touchés (déjà en mode liste).
- Correctif : `confirmMap` met le ref à « liste » avant de choisir le point (`TripScreen.tsx`).
- Pourquoi les tests ne l'ont pas vu : la fausse navigation n'appelait pas `beforeRemove` sur
  `popTo`. Elle le fait désormais, comme le vrai navigateur, et note le départ seulement s'il n'est
  pas empêché.
- Tests : le test de la carte sur l'arrivée, vu rouge avec la fausse navigation corrigée, puis vert ;
  deux nouveaux — la carte sur le départ (arrivée connue) ouvre l'estimation (vu rouge puis vert), la
  carte sur l'arrivée sans départ revient à la liste sur le départ. Client : 282 tests verts, lint
  et `tsc` verts. `make test` non relancé en entier : seule l'app Client change, et les reliquats
  Redis des scénarios de concurrence attendent toujours l'accord pour être effacés.
- Vu sur l'émulateur Client (OSM et Photon) : accueil, « Où allez-vous ? », « Carte », arrivée
  « vers Tradex MAKEPE », « Valider ce point » → estimation (450 FCFA, itinéraire tracé) ; depuis
  l'estimation, départ déplacé sur la carte (« vers Bonamoussadi Village ») → retour à la même
  estimation, mise à jour ; « retour » depuis l'estimation → accueil.
