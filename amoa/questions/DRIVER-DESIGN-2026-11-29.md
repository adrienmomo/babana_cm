# Refonte visuelle de l'app Chauffeur — 29 novembre 2026

Demande du maître d'ouvrage :

> start coding the driver app designs, use this logo to get the app icons. Use The B for the app
> icons and use the full logo for the splash screens. Thing that you think worth keeping as it is
> should be kept, use your motion skills or install them to get the smoothest transitions and
> animations between the views

Les maquettes de référence sont dans le projet Google Stitch « Babana Moto-Taxi App Suite »,
revues et corrigées le même jour (couleurs, mentions inventées, règles métier absentes du code).

Questions posées avant le code, et réponses :

- **Couleur de marque** : le logo est teal (dégradé #17AEAF → #058B8C), l'app et les maquettes
  étaient vertes (#1A9E5C). Réponse : **le teal du logo, dans les deux apps**.
- **Animations** : outils de React Native seuls, ou Reanimated 4. Réponse : **installer Reanimated 4**.
- **Thème par défaut** : les maquettes Chauffeur sont sombres. Réponse : **garder celui du
  téléphone** (clair et sombre sont donc tous deux soignés).

## Étape 1 — Marque et socle des animations

**Icônes.** Le B du logo, en blanc, sur le dégradé teal du logo : icônes Android classiques
(carrées arrondies et rondes), icône adaptative Android 8+ (fond, avant-plan, couche monochrome
pour les icônes à thème d'Android 13), icône iOS 1024 unique. Tout est produit par
`apps/driver/branding/generate.py` depuis `branding/babana-logo.png` (le fichier fourni) ; le
script demande Pillow, il ne tourne jamais au build — ses sorties sont commitées.

**Splash.** Le logo complet, 170 dp de large, centré, sur blanc (ou #121417 en thème sombre du
téléphone) :

- Android avant 12 : thème de lancement (`AppTheme.Launch`, fond `launch_screen`) ;
- Android 12+ : écran de lancement du système (`values-v31`), le logo tient dans son cercle de
  192 dp ;
- iOS : `LaunchScreen.storyboard`, image `SplashLogo`, couleur `SplashBackground` claire/sombre ;
- puis le splash animé de l'app (`BrandSplash`) reprend exactement la même image au même endroit :
  le logo respire pendant le chargement de la session, une barre fine apparaît si l'attente
  dépasse 0,9 s, puis le logo grandit et s'efface pour découvrir l'app.

Piège trouvé à l'émulateur : entre l'écran natif et le splash animé, environ une seconde d'écran
blanc (la racine de React Native est vide tant que le JavaScript charge). Correctif : le logo
reste le fond de la fenêtre (`MainActivity`, `setBackgroundDrawableResource`) — chaque écran peint
son propre fond par-dessus. Vu à l'émulateur : le logo ne quitte plus l'écran du lancement à
l'accueil.

**Couleur.** La palette partagée (`packages/ui/src/theme.tsx`) passe au teal du logo pour les
thèmes clair, sombre et noir ; le repère « chauffeur » de la carte aussi
(`packages/maps/src/markerColors.ts`). L'app Client change donc de couleur avec, sans autre
changement. Ses icônes et son splash ne sont pas touchés (non demandé).

**Animations.** `react-native-reanimated` 4.7.1 et `react-native-worklets` 0.13.1 (seule paire
compatible avec React Native 0.86 ; les versions suivantes demandent 0.87). Plugin Babel des
worklets, résolveur et minuteries Reanimated sous Jest. Le vocabulaire commun est dans
`src/motion.ts` (durées, courbes, ressort, entrée en cascade, « Réduire les animations » du
téléphone respecté partout) ; `PressableScale` donne à chaque bouton un enfoncement sur ressort.
Transitions entre écrans : celles de la pile native (glissement depuis la droite, la fin de course
monte du bas, fondu à la connexion), qui tournent hors du fil JavaScript.

Point d'attention : `@babana/ui` et `@babana/maps` sont lus depuis leur `dist/` (non suivi par
git). Après un changement de palette, `npm run build -w @babana/ui -w @babana/maps` avant de
relancer Metro — sinon l'app garde l'ancienne couleur.

Tests : Chauffeur 479/479, Client 243/243, cartes 92/92 ; `tsc --noEmit` propre.

## Étape 2 — Accueil et commandes de course

Gardé tel quel (déjà juste) : la carte plein écran, la feuille du bas, la bascule à glisser, les
boutons ronds sur la carte et leur placement. Les tests qui fixent des choix antérieurs du maître
d'ouvrage (accès du panneau de 48 à 56 dp, montant en gras 700, Solde au-dessus de la course
directe) sont respectés, pas réécrits.

- **Accueil** : la feuille monte du bord à l'ouverture (et redescend quand une proposition ou une
  course prend sa place, qui montent à leur tour) ; poignée en tête de feuille ; « Priorité » et
  « N commandes » deviennent deux cartes côte à côte ; les boutons de la carte apparaissent en
  cascade et s'enfoncent sous le doigt ; une pastille d'état devant « Connexion au service
  établie » (teal connecté, ambre qui bat en reconnexion, rouge hors connexion).
- **Glisser pour…** : le curseur, sa traînée et le retour sur ressort tournent sur le fil de
  l'interface ; à la confirmation, le curseur va au bout avant de revenir ; au repos il esquisse
  le geste trois fois puis s'arrête (une animation sans fin consommait de la batterie et noyait
  les minuteries des tests — constaté : 13 tests de course rouges, retrouvés verts).
- **Compte à rebours** : le chiffre bat à chaque seconde, l'anneau pulse dans les dix dernières.
- **Messages sous la bascule** (refus, selfie, solde) : entrent et sortent en fondu.

Note de style : la configuration Prettier du dépôt est celle du modèle React Native (80 colonnes)
alors que le code suit 140 colonnes ; je n'ai formaté que mes fichiers, dans le style du code
existant.

## Étape 3 — Écrans secondaires et course

- **Connexion** : le logo complet en tête, à la taille du splash (le splash s'efface sur lui),
  « Babana Pro » dessous (le test qui exige le nom de l'app est respecté). `PhoneSignIn`
  (`@babana/ui`, partagé avec l'app Client et le web) gagne un emplacement `header` facultatif :
  rien ne change côté Client.
- **Encaissement** : le montant dans une carte teal, plus grand ; les blocs entrent l'un après
  l'autre ; une coche qui rebondit à la confirmation ; l'attente réseau entre et sort en fondu.
- **Listes** (Mes courses, Ma caisse, Solde, Argent, Priorité, historique des points, Note des
  clients, Parrainage, Mon profil, dossier en attente) : les lignes entrent en cascade (plafonnée
  à 8 lignes, pour ne pas retarder la lecture).
- **Course et proposition** : la carte change de taille en glissant d'une étape à l'autre ; le titre
  d'étape se fond ; les messages rapides et le message reçu du client entrent et sortent en fondu.
- **Lancement (Android 12+)** : l'écran système fondait son logo avant de passer la main — un
  clignement, puisque le même logo est déjà dessous. Il passe désormais la main d'un coup. Vu à
  l'émulateur depuis le lanceur : le logo ne bouge plus de l'icône à l'app.

Vu à l'émulateur (Android 14, clair et sombre du téléphone) : splash, accueil, Ma priorité,
Argent, transitions entre écrans. Non vus à l'écran dans cette séance : la connexion (il aurait
fallu déconnecter le compte de démonstration), une proposition et une course réelles (il faut
le parcours client complet), l'encaissement, iOS (rien de lancé sur simulateur).

## Ce qui reste

- Les maquettes Stitch du Chauffeur sont sombres et plus « tableau de bord » ; cette séance a gardé
  la structure actuelle des écrans (déjà validée écran par écran) et lui a donné la marque et le
  mouvement. Une reprise plus profonde, écran par écran (Mon profil, Solde, Course directe,
  Documents), reste à faire si le maître d'ouvrage le souhaite.
- L'app Client a la nouvelle couleur mais garde ses anciennes icônes et son ancien lancement.
- À vérifier sur un vrai téléphone d'entrée de gamme : fluidité des cascades sur les longues listes.

## Étape 4 — Écrans d'après les maquettes Stitch (même jour, suite)

Demande : « go on with the stitch design implementations in the driver app ».

Les maquettes Stitch ne sont pas reprises pixel pour pixel : leur langage l'est (petits intitulés
en capitales, grands chiffres, cartes bordées, pastilles d'état, tuiles d'icône), posé une fois
dans `src/components/kit.tsx` et réutilisé partout. Ce qui existe dans l'app et pas dans la
maquette reste (le QR code du parrainage, « Fonds disponibles », « Ma caisse » dans le profil,
l'arrêt intermédiaire de la course directe) ; ce que la maquette montre et que l'app n'a pas
n'est pas ajouté. Aucun libellé ni test n'a changé : les tests vérifient des identifiants et des
textes, pas des styles.

- **Solde** : carte vedette (solde, fonds disponibles) avec trois tuiles d'action, « Recharger »
  en plein ; la limite en carte avec tuile ✓ / ! ; chaque opération en carte, avec tuile par type
  et pastille « En attente » / « Refusée » sur les demandes.
- **Argent** : la carte Solde en tête ; la recette du jour choisi au-dessus de sept barres
  proportionnelles (la hauteur est un dessin ; les montants restent ceux d'Odoo) ; « Dernières
  commandes » en ligne à tuile.
- **Ma priorité** : total en carte vedette ; chaque sorte de points en carte avec tuile et jauge
  de sa couleur.
- **Mon profil** : identité en carte vedette (photo dans un anneau teal, pastille « Compte
  chauffeur validé ») ; menu en lignes à tuiles ; une carte par pièce avec tuile d'état ;
  l'apparence en carte.
- **Mes courses** : pastille d'état (Encaissée / Terminée / Annulée), itinéraire vertical, montant
  à droite.
- **Parrainage** : filleuls en cartes avec tuile à l'initiale teintée par l'état ; tuiles de
  chiffres bordées.
- **Ma caisse, journal des points, note des clients** : mêmes cartes, mêmes intitulés.
- **Course directe** : poignée et titre « Où va le client ? », destination en carte à tuile, prix
  en carte teal avec pastille « Prix fixe » (masquée tant qu'il n'y a pas de devis), libellé
  « NOM DU CLIENT ».
- **Inscription** : étape 1 sur 2 avec barre ; documents en étape 2 sur 2 avec « N/3 déposées »
  et une carte par pièce — et l'écran défile désormais (la troisième pièce sortait de l'écran) ;
  attente de validation avec sablier et cartes ; dossier refusé / suspendu avec icône et motif en
  carte.
- **Connexion** : l'en-tête du logo n'est plus un bloc « accessible » (Android le surlignait en
  gris au toucher) ; « Babana Pro » porte le rôle d'en-tête.

Vu à l'émulateur : Solde, Argent (clair et sombre), Ma priorité, Mon profil, Mes courses,
Parrainage, Ma caisse, journal des points, Course directe (avant et après devis), connexion,
profil d'inscription, documents, dossier refusé, dossier en attente.

Pour voir l'inscription, j'ai créé un chauffeur de test sur la base locale (+237690119977, en
attente), l'ai passé « refusé » puis « en attente » avec trois pièces factices en SQL, puis j'ai
supprimé ces pièces ; le chauffeur de test reste dans la base locale (jetable). Le chauffeur de
démonstration est reconnecté sur l'émulateur, permissions de notification et de position rendues.

Constaté en passant : `uiautomator dump` attend que l'écran soit immobile ; le splash animé, qui
respire tant que la session se charge, l'a bloqué 18 minutes pendant que Metro reconstruisait le
paquet. Sans effet pour un chauffeur, à savoir pour l'outillage de vérification.

Reste : la proposition et la course en cours (maquettes sombres « tableau de bord ») et la feuille
du centre de sécurité ne sont pas reprises — il faut un parcours client complet pour les voir.
