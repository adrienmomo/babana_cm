# SLIDING-SHEETS — feuilles qu'on baisse pour la carte, app Client (27 décembre 2026)

Demande du maître d'ouvrage : « le comportement de glissement partout où il s'applique, pour donner
plus de place à la carte ». Périmètre arbitré le même jour : **app Client seulement** pour l'instant
(l'app Chauffeur plus tard).

## Ce qui a été essayé, puis abandonné le même jour

Une première version (glissement maison, `PanResponder` + Reanimated) gardait la carte et la feuille
l'une sous l'autre, et coupait la feuille à sa partie haute une fois baissée. Jugée « laide » sur
émulateur par le maître d'ouvrage : en remontant, on voyait un vide, et le contenu ne revenait qu'à
la fin du geste. Jamais commitée.

## Arbitrages du maître d'ouvrage (27 décembre)

- Le contenu reste visible et entier ; feuille baissée, il ne défile pas.
- Bibliothèque : **`@gorhom/bottom-sheet`** (5.2.14), avec **`react-native-gesture-handler`**
  (2.33.1, la dernière 2.x : la bibliothèque est écrite pour l'API 2, la 3.0 l'a changée).
- Un repli qui ne bloque jamais l'écran quand les animations ne sont pas disponibles.

## Construit

- `apps/client/src/components/SlidingSheet.tsx` : deux positions -- le haut seul (`peek`) ou tout le
  contenu, ouvert au départ, sans animation d'entrée. Rouverte d'elle-même quand `openKey` change.
  Baissée, la partie repliée sort de l'arbre d'accessibilité. Poignée : appui, ou action du lecteur
  d'écran, pour basculer.
- **Repli sans blocage** : téléphone sans animations (`useReducedMotion`) → une feuille simple,
  sans la bibliothèque, posée au bas de l'écran, basculée d'un appui sans mouvement. Même feuille si
  la bibliothèque n'a pas pris sa place 1,2 s après l'ouverture (même filet qu'`Appear`).
- **La carte sous la feuille** : la carte ne change plus de taille ; la feuille dit ce qu'elle couvre
  (`onCover`), et la carte le reçoit (`bottomInset`, nouveau dans `@babana/maps`) : centre,
  recentrage, motos révélées et cadrage d'itinéraire dans la partie visible, et la carte glisse de
  la moitié de l'écart quand la feuille bouge. Les trois fournisseurs : Google natif (rembourrage de
  la carte), Leaflet (projection décalée), Google JS (`panBy`). Jamais relayé comme désignation.
  Réservé aux cartes sans réticule (documenté dans `MapViewProps`).
- Accueil : « Où allez-vous ? » reste visible ; le bouton « ma position » suit le bord de la feuille.
- Attente : l'état de la recherche reste visible ; le halo suit le départ dans la partie visible ;
  la feuille se rouvre à chaque changement d'état (« Réessayer » jamais sous le bord). Au passage :
  un titre de deux lignes ne pousse plus la roue hors de l'écran (défaut antérieur, vu sur émulateur).
- Suivi : l'étape reste visible ; la feuille se rouvre à chaque étape, au contrôle « Tout va bien ? »,
  à la question du casque, à l'alerte de sécurité et quand le chauffeur peut annuler. Pas sur une
  coupure réseau (elle rouvrirait sans cesse sur un réseau faible).
- Leaflet : une carte redimensionnée reprend sa taille et garde son centre (`babanaResize`) --
  défaut vu pendant la première version, gardé parce qu'il vaut pour toute carte redimensionnée.

## Je propose D-suivant (dépendance)

`@gorhom/bottom-sheet` et `react-native-gesture-handler` entrent dans l'app Client. Le second est un
module natif : toute version Client à partir de celle-ci demande une nouvelle APK, et l'app
Chauffeur, le jour où elle les prend, aussi. À ratifier au débrief, ou non.

## Restent à faire, ou à décider

- L'écran de commande garde son glissement maison (feuille qui monte sur la carte, barre fixe) : à
  passer sur la même feuille, pour un seul comportement partout ?
- App Chauffeur : hors périmètre ce jour (arbitrage du maître d'ouvrage).
- Le contenu ouvert dépasse rarement 85 % de l'écran ; au-delà, il défile dans la feuille ouverte.

## Vu sur l'émulateur (Pixel, emulator-5556, APK Client reconstruite pour le module natif)

- Accueil : feuille baissée au doigt puis remontée ; le contenu reste entier pendant tout le geste
  (plus de vide en remontant) ; le départ reste au milieu de la partie visible, et le bouton « ma
  position » suit le bord de la feuille.
- Attente (course locale de test, annulée ensuite) : feuille baissée, l'état reste visible ; à
  « aucun chauffeur », la feuille s'est rouverte d'elle-même avec « Réessayer » ; le halo de recherche
  suit le départ.
- Défaut trouvé et corrigé : posée sans animation, la bibliothèque n'appelle ni `onChange` ni
  `onAnimate` -- la carte ne savait pas qu'elle était couverte (départ sous la feuille, bouton
  « ma position » caché). La feuille dit désormais sa place à chaque position prise.

**Non vu** : suivi (aucun chauffeur sur cet émulateur), feuille simple de repli sur un téléphone sans
animations (couverte par les tests), export web ouvert dans un navigateur (le bundle se construit).

**À surveiller sur un vrai téléphone** : la carte OpenStreetMap est désormais plein écran sous la
feuille. Après un grand glissement de la carte au doigt, une zone est restée sans tuiles quelques
secondes, jusqu'au recentrage suivant ; l'émulateur signalait « tile memory limits exceeded »
(mémoire de rendu de la WebView). Avertissement sans conséquence vu : Reanimated signale que la
bibliothèque passe des listes de dépendances ignorées sur natif.

## App Chauffeur (27 décembre, suite)

À la demande du maître d'ouvrage : « étendre le glissement à l'app Chauffeur, avec la nouvelle
bibliothèque ».

- `SlidingSheet` passe dans `@babana/ui` (les deux apps), avec `coverValue` : la hauteur couverte
  image par image, pour ce qui flotte au-dessus du bord de la feuille. Les fonctions animées portent
  leur directive `'worklet'` (paquet compilé par `tsc`).
- **Accueil au repos** : le panneau du bas se baisse. **Arbitrage du maître d'ouvrage** : la bascule
  en ligne / hors ligne passe au-dessus de la ligne Priorité · Encaissé et reste visible feuille
  baissée -- passer hors ligne ne demande jamais de rouvrir la feuille. Le test qui portait l'ordre
  du 19 novembre (ligne au-dessus de la bascule) est réécrit sur cet arbitrage.
- Les boutons de la carte (recentrer, sécurité, solde, course directe) sortent de la feuille : une
  couche qui suit son bord pendant le geste. Au repos, la carte reçoit la hauteur couverte : la moto
  reste au milieu de la partie visible.
- **Proposition** : jamais repliable (compte à rebours et « Accepter » toujours visibles).
- **Course en cours** : pas de feuille du bas -- la carte de la course est en haut, les actions à
  droite, le glissement principal seul en bas. Y mettre une feuille glissée est une refonte d'un écran
  utilisé en roulant ; non faite, à proposer à part.
- Dépendances ajoutées à l'app Chauffeur (`@gorhom/bottom-sheet`, `react-native-gesture-handler`) :
  nouvelle APK Chauffeur nécessaire, comme pour le Client.

**Vu sur l'émulateur Chauffeur (Pixel_3a_API_34, emulator-5554, APK de débogage reconstruite avec
`-PreactNativeDevServerPort=8083`, carte Google)** : chauffeur démo connecté ; bascule en haut du
panneau (ici « Corrigez les problèmes ») ; panneau baissé au doigt puis remonté, les boutons de la
carte suivent son bord pendant le geste, la moto reste au milieu de la partie visible.

**Défaut trouvé et corrigé** : une fois le composant passé dans `@babana/ui` (compilé par `tsc` en
CommonJS), l'appel de `scheduleOnRN` dans une fonction animée capturait l'objet du module
`react-native-worklets` entier, que Worklets ne copie pas vers le fil de l'interface (« Cannot copy
value of type NativeWorklets ») : les animations s'arrêtaient, le splash du Client ne s'effaçait
plus. Corrigé en capturant la fonction seule.

**Incident d'environnement** : sur emulator-5556 (AVD Client), l'app Chauffeur était une version de
publication pointée vers le serveur de dev (versionCode 3). Je l'ai remplacée par erreur par une
version de débogage locale (`install -r -d`, données gardées) ; elle reste bloquée sur le splash avec
la session du serveur de dev. À restaurer avec l'APK de publication (`code/infra/devserver/README.md`)
ou `pm clear cm.babana.driver`. La vérification Chauffeur a été faite sur emulator-5554.

**Non vu** : course en cours et proposition (inchangées), feuille simple de repli sur un téléphone
sans animations (couverte par les tests).

**Révision du même jour (maître d'ouvrage)** : la ligne Priorité · Encaissé reste en haut, au-dessus
de la bascule (ordre du 19 novembre rétabli, son test aussi) ; c'est elle qui s'efface feuille
baissée. Nouveau mode de `SlidingSheet` : `peekPlacement="bottom"` -- la partie gardée en bas, le
reste au-dessus, qui monte et s'efface sous la poignée à mesure que la feuille descend (décalage et
fondu suivent sa position, image par image). Feuille simple de repli : le reste au-dessus, retiré
d'un appui. Vu sur emulator-5554 : baissée, il ne reste que « Hors ligne · glisser pour démarrer » ;
remontée, la ligne revient pendant le geste.

## Écran de commande (27 décembre, suite)

À la demande du maître d'ouvrage : baisser la feuille de l'estimation pour voir le trajet, le départ
et l'arrivée restant visibles. Le glissement maison de l'écran (feuille qui montait sur une carte de
hauteur fixe) est remplacé par `SlidingSheet` : la carte, entière sous la feuille, cadre l'itinéraire
au-dessus (`bottomInset`) ; le bloc Départ / arrêts / Arrivée (« + Arrêt » compris) reste ; le prix,
sa validité et son détail glissent sous le bord. Une estimation en échec ou expirée rouvre la
feuille. Commander reste dans la barre fixe, hors de la feuille. Spécification THIRD-PARTY mise à
jour (paragraphe « Glisser du doigt », critère 13).

Vu sur emulator-5556 : feuille ouverte, baissée (trajet cadré au-dessus, Départ / Arrivée et
Commander visibles), remontée (le prix revient pendant le geste). Après un glissement de la carte
au doigt, une zone sans tuiles est restée, comme sur l'accueil -- l'AVD tourne depuis 4 jours, et
ce symptôme y a déjà été guéri par un démarrage à froid (réseau/DNS) : à revoir après redémarrage.
