# THEME-LIGHT-DEFAULT — le thème clair par défaut dans les deux apps (11 décembre 2026)

Demande du maître d'ouvrage : « Make the apps use the white theme by default ».

## Ce que cela remplace

Les 29 et 30 novembre (`DRIVER-DESIGN-2026-11-29.md`, `CLIENT-DESIGN-2026-11-30.md`), la réponse
était « garder celui du téléphone » : tant que rien n'était choisi dans « Mon compte », l'app
suivait le réglage clair ou sombre du téléphone, et le lancement aussi. Ce n'était pas une décision
numérotée ; la nouvelle réponse est consignée ici.

## Fait

- **`@babana/ui` (`theme.tsx`)** : `DEFAULT_THEME_MODE = 'light'`, au lieu de `'system'`, pour le
  fournisseur et pour le contexte sans fournisseur. Un choix déjà gardé sur le téléphone l'emporte,
  « Téléphone » compris : seuls ceux qui n'ont jamais choisi passent au clair. Le sélecteur
  « Apparence » est inchangé (Téléphone, Clair, Sombre, Noir) ; « Clair » y est coché par défaut.
- **Parties natives** : le fournisseur règle l'apparence native sur le choix de l'app
  (`Appearance.setColorScheme` : clair → `light`, sombre et noir → `dark`, Téléphone →
  `unspecified`). Sur Android, c'est `AppCompatDelegate.setDefaultNightMode` : ce qu'Android
  dessine d'après le thème `DayNight` de l'activité suit l'app, plus le téléphone. Aucune des deux
  apps n'appelle `Alert.alert` aujourd'hui (confirmations dessinées dans l'app) ; c'est une garde
  pour les fenêtres natives à venir. Les deux activités déclarent déjà `uiMode` dans
  `configChanges` : pas de recréation. Le web (react-native-web) n'a pas ce réglage : rien n'y est
  appelé. Hors de portée : les fenêtres du système (permissions, fenêtre « activer la
  localisation » des services Google) suivent le téléphone.
- **Lancement toujours blanc** : `values-night/colors.xml` supprimé dans les deux apps (le fond du
  lancement natif Android, avant 12 et 12+, reste `#FFFFFF`) ; couleur `SplashBackground` iOS sans
  variante sombre ; `BrandSplash` (le splash animé, même couleur que le lancement natif) ne lit plus
  le réglage du téléphone. Le thème choisi dans l'app n'est pas encore lu au lancement : celui qui a
  choisi « Sombre » voit donc un lancement blanc, puis son app sombre — comme le voyait déjà, avant,
  un téléphone clair avec « Sombre » choisi.

## Tests

Vus rouges puis verts :
- rien de choisi, téléphone en sombre : thème clair, « Clair » coché (`apps/client/src/__tests__/theme.test.tsx`) ;
- l'apparence native suit le choix de l'app : `light`, puis `dark` (Noir), puis `unspecified` (Téléphone) ;
- téléphone en sombre : le splash animé reste blanc (`brandSplash.test.tsx`, Client et Chauffeur).

Ajouté vert d'emblée (garde) : « Téléphone » choisi, téléphone en sombre → app sombre.

Client 286 tests verts, Chauffeur 519 ; `make lint` vert (un avertissement préexistant dans
`@babana/maps`) ; `tsc` vert pour les deux apps et `@babana/ui`. `make test` non relancé en entier :
reliquats Redis locaux des scénarios de concurrence, effacement en attente d'accord.

## Vu sur les émulateurs (11 décembre, apps de débogage reconstruites, OSM et Photon)

- **Client** (emulator-5554, aucun thème gardé), téléphone passé en sombre
  (`cmd uimode night yes`) : lancement natif blanc, splash animé blanc, accueil clair ; « Mon
  profil » → « Apparence » : « Clair » coché. Choisir « Téléphone » passe aussitôt l'app en sombre
  (le retour au réglage du téléphone fonctionne malgré l'apparence native imposée), « Clair » la
  ramène. Le Client garde désormais « Clair » enregistré (équivalent au défaut).
- **Chauffeur** (emulator-5556) : « Téléphone » y était enregistré d'une séance précédente — il
  suit donc le téléphone, comme prévu pour un choix déjà fait. Lancement natif blanc avec le
  téléphone en sombre ; l'app démarre normalement après la reconstruction.
- Les deux émulateurs sont remis en mode clair.
- **Effet pour les testeurs** : seulement à la prochaine version (le lancement blanc est natif). Un
  testeur qui avait déjà choisi un thème dans « Mon compte » le garde.
