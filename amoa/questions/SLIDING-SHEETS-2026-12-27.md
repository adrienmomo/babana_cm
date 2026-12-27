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
