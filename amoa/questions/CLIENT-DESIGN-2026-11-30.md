# Refonte visuelle de l'app Client — 29-30 novembre 2026

Demande du maître d'ouvrage : « go on with the client app stitch designs » (après l'app
Chauffeur, `DRIVER-DESIGN-2026-11-29.md`). Mêmes réponses que pour le Chauffeur : le teal du
logo, Reanimated 4, le thème du téléphone par défaut.

## Marque et socle

- Le générateur d'icônes passe de `apps/driver/branding/` à `code/branding/` et prend l'app en
  argument (`python3 branding/generate.py driver|client`). Client : le B blanc sur teal (Android
  classique, adaptatif, monochrome ; iOS), le logo complet au lancement (Android < 12 et 12+,
  iOS), et l'icône du web (`favicon.png`, `icon-192/512.png`, copiées par `build:web`).
- Splash animé et écran de connexion au logo : les mêmes que le Chauffeur.
- Reanimated 4.7.1 + worklets 0.13.1 dans le Client, plugin Babel, Jest. **Export web** : webpack
  transpile désormais Reanimated et worklets, et définit `__DEV__` — sans lui le bundle compilait
  puis s'arrêtait au chargement (page blanche, « __DEV__ is not defined »), trouvé en ouvrant le
  bundle dans Chrome. Rechargé ensuite sans erreur de console.
- Les briques d'écran (intitulés, chiffres, pastilles, tuiles, carte) passent dans `@babana/ui`
  (`kit.tsx`, sans animation, donc sans risque pour le web) ; chaque app garde sa carte animée
  (`components/kit.tsx`).

## Écrans

- **Accueil** : la carte en grand avec la recherche flottante ; dessous, une feuille avec le
  trajet en étapes verticales (pastille de la couleur de l'épingle : départ bleu, arrêts ambre,
  arrivée rouge), les destinations récentes, les motos disponibles et « Suivant ». Le réticule
  marque toujours le centre exact de la carte (la carte reste un bloc, la feuille ne la couvre
  pas).
- **Votre course (devis)** : le trajet en carte, Standard / Confort en cartes à choisir (rôle
  « radio »), le prix en carte. Le prix n'est montré que pour la gamme choisie, comme avant (pas
  de prix inventé sur l'autre).
- **Recherche d'un chauffeur** : deux ondes décalées autour du départ, feuille avec l'état, le
  trajet et le prix en carte teal.
- **Suivi de course** : la carte en haut, une feuille dessous (étape, carte du chauffeur, messages,
  actions, trajet) ; « Position mise à jour » flotte sur la carte.
- **Ajouter un arrêt, Course terminée, Facture, Mes courses, Mon profil, Code de parrainage** :
  cartes bordées, grands montants, pastilles d'état, itinéraire vertical, ancien prix barré.

Seul test touché : la fausse version de `@babana/maps` dans `TrackingScreen.test.tsx` gagne la
table `MAP_MARKER_COLORS` (comme les autres tests d'écran) ; aucune valeur attendue ne change.

Tests : Client 243/243, Chauffeur 479/479 ; lint et `tsc --noEmit` propres.

## Vu sur les émulateurs (redémarrés à la demande)

Une course complète entre les deux émulateurs : accueil, devis, recherche (ondes), proposition
chez le chauffeur (compte à rebours rouge), suivi « arrive » puis « est arrivé » puis « en cours »,
ajout d'arrêt (ouvert puis annulé), course terminée côté client, encaissement côté chauffeur avec
la coche. Aussi : connexion, Mon profil, Mes courses, Facture, Code de parrainage. Retouché après
coup : le texte du parrainage et « Encaissement enregistré. » sont centrés.

## Trouvé en route (environnement local, pas le code)

- Après le redémarrage, `mock-maps` et `mock-google-identity` étaient arrêtés (code 255) : le devis
  échouait (« Impossible de calculer l'itinéraire »). Relancés avec `docker start`.
- La base gardait les valeurs d'une suite interrompue (`dispatch_radius_meters` = 40,
  `dispatch_widenings` = 0) et `dispatch-radius.ts restore` ne fait rien quand son fichier de
  sauvegarde a disparu (le redémarrage vide `$TMPDIR`). Remis aux valeurs par défaut du code
  (2 000 m, 2 élargissements) par `set_param`. **À arbitrer** : `restore` pourrait retomber sur
  les valeurs par défaut au lieu de ne rien faire quand la sauvegarde manque.
- La course de vérification est enregistrée dans la base locale (400 FCFA, chauffeur de démo).

## Reste

- iOS non vérifié (aucun simulateur lancé).
- La feuille du centre de sécurité et l'écran « course annulée » du client n'ont pas été vus.

## Icône du Client (30 novembre, suite)

Demande : « For the client Icon only the B should be coloured on a white background ». Le
générateur pose désormais, pour le Client seulement, le B dans ses couleurs (dégradé teal du logo)
sur fond blanc : icônes Android classiques et adaptative, iOS, favicon et icônes du web. La couche
monochrome (icônes à thème d'Android 13) garde la forme du B. Le Chauffeur garde le B blanc sur
teal (fichiers régénérés identiques). Vu dans le tiroir d'applications de l'émulateur.
