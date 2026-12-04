# WHITE-SCREEN — écran blanc sous la carte (4 décembre 2026)

Signalé par le maître d'ouvrage : sur de vrais téléphones, avec la dernière version, l'accueil de
l'app Client montre la carte et rien dessous — ni départ, ni arrivée, ni bouton. Vu le même jour
sur l'émulateur client, une fois, sans réglage particulier.

## Cause

La feuille du bas entrait par une animation d'entrée Reanimated (`entering={sheetIn}`, glissée
depuis le bord de l'écran). Une animation d'entrée, de sortie ou de mise en page (`entering`,
`exiting`, `layout`) part d'un état **caché** — hors écran, transparent — et ne montre l'élément
que si elle s'exécute. Quand elle ne s'exécute pas, l'élément reste caché.

**Reproduit à coup sûr** : animations du système coupées (`animator_duration_scale = 0` —
options pour développeurs, économiseur de batterie de nombreux constructeurs, réglages
d'accessibilité) → feuille hors écran, aucun nœud visible sous la carte. Cinq lancements avec les
réglages par défaut : feuille présente ; GPS coupé au lancement (piste du maître d'ouvrage) :
feuille présente, avec le bandeau « Position indisponible ». Le cas vu une fois sans réglage n'a
pas été reproduit ; même mécanisme, déclencheur non identifié — d'où un correctif qui ne dépend
pas du déclencheur.

Même exposition ailleurs : 50 animations de ce type dans les deux apps — panneau de course et de
proposition du chauffeur, encaissement, feuille de suivi du client, cartes, listes.

## Fait

- **Plus aucun élément n'attend une animation pour être visible** : toutes les props `entering`,
  `exiting` et `layout` retirées des deux apps ; constructeurs correspondants retirés de
  `motion.ts`, dont l'en-tête porte la règle. `Card` ne prend plus d'`index` (il ne servait qu'à la
  cascade d'entrée) ; `PressableScale` ne prend plus d'`entering`. Restent les animations qui
  partent d'un état visible : enfoncement au doigt, ressorts, valeurs partagées.
- **Splash** : voile opaque posé sur toute l'app, retiré seulement par le rappel de fin de son
  fondu. Si ce rappel ne vient jamais, l'app entière reste blanche. Filet : le voile se retire au
  plus tard 1,2 s après le début de sa sortie, une seule fois.
- **Garde** : règle de lint (`no-restricted-syntax`, `.eslintrc.cjs`) sur `entering` / `exiting` /
  `layout` dans `apps/**`, et `test/config/no-layout-animations.test.ts`.
- Tests vus rouges avant le correctif : `no-layout-animations.test.ts` (les deux apps),
  `brandSplash.test.tsx` (les deux apps, fondu qui ne rappelle jamais sa fin).

## Vu à l'écran

Animations du système coupées sur les deux émulateurs : accueil client complet (départ, arrivée,
raccourcis, « Moto disponible », Suivant) ; accueil chauffeur complet.

## Ce que l'on perd

Les entrées en glissé / fondu des feuilles, cartes et lignes de liste (refonte du 29 novembre) :
les éléments apparaissent d'un coup. Une entrée animée pourrait revenir, à condition de partir de
l'état visible (par exemple une valeur partagée qui ne fait que déplacer de quelques pixels un
élément déjà opaque) — à décider.

`make test` : tout vert sauf les 2 tests déjà rouges avant ce correctif (`app-names.test.ts`, écran de
lancement iOS, en attente d'arbitrage) ; contrôle du bundle web relancé seul : vert.
