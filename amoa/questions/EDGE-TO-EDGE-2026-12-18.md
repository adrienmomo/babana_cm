# EDGE-TO-EDGE — les apps passaient sous les barres du téléphone (18 décembre 2026)

Signalement : « On some phones and tablet the apps are sliding below the phone top bar and bottom
navigations. »

## Cause

Les deux apps visent le SDK Android 36. Depuis Android 15, une app qui vise le SDK 35 ou plus est
dessinée **sous** la barre d'état et sous la barre de navigation (edge-to-edge imposé) ; c'est à
l'app de laisser la place. Aucun écran ne le faisait (`SafeAreaProvider` à la racine, mais aucune
marge lue nulle part). Sur Android 14 et avant, le système gardait l'app entre les barres : nos
émulateurs (Android 14) ne pouvaient pas le montrer.

Reproduit sur émulateur en activant `edgeToEdgeEnabled` (ce qu'Android 15 impose) : sur l'accueil
chauffeur, la pastille de connexion et l'avatar sous l'heure et les icônes, le curseur « Hors
ligne · glisser pour démarrer » contre la barre de geste. Même effet, et deux de plus trouvés en
vérifiant : **le clavier** ne fait plus rétrécir la fenêtre (le montant de « Recharger le solde »
disparaissait sous lui) ; `StatusBar backgroundColor` n'a plus d'effet (barre rouge de l'accueil
bloqué).

## Fait

- `edgeToEdgeEnabled=true` dans les deux apps : chaque version d'Android dessine pareil, et les
  émulateurs Android 14 montrent ce que voient les téléphones récents.
- `SystemBarsFrame` (`@babana/navigation`), monté à la racine des deux apps (`AppFrame`) : retire
  les marges système une fois pour toute l'app (haut, bas, côtés — encoches, tablettes en
  paysage), peint la zone des deux barres sur le fond du thème, et annonce des marges nulles aux
  écrans — les en-têtes de navigation ne les ajoutent pas une seconde fois. Sur Android, il remonte
  aussi le contenu de la hauteur du clavier, comme le faisait la fenêtre (`adjustResize` est sans
  effet en edge-to-edge). Rendu identique à celui d'avant sur les anciens téléphones.
- `StatusBarTint` remplace `StatusBar backgroundColor` : la barre rouge de l'accueil chauffeur
  bloqué continue sous l'heure comme avant.
- Fenêtres `Modal` (hors du cadre) : les feuilles (annulation, solde, centre de sécurité)
  s'arrêtent au-dessus de la barre de navigation (`SafeAreaView`) ; le menu du compte se place sous
  la barre d'état ; la conversation de course reste entre les deux barres. Celles qui ont un champ
  (annulation « Autre », solde, conversation) remontent au-dessus du clavier
  (`KeyboardAvoidingView` en `padding`, aussi sur Android).
- `@babana/ui` déclare `react-native-safe-area-context` (déjà présent dans les deux apps et dans
  `@babana/navigation`) ; verrou mis à jour, `npm` d'accord.

## Tests

`make test` : Odoo 0 échec sur 1 345, suites JS vertes (dont client 329, chauffeur 583,
navigation 8), intégration 115 sur 117 (l'écart connu de l'écran de lancement iOS), temps réel
315 sur 316 (point ouvert 2). `make lint` et `make typecheck` verts.

- `SystemBarsFrame.test.tsx` : contenu hors des barres, marges nulles pour les écrans, teinte de la
  zone de la barre d'état, clavier Android (vu rouge avant le code, vert après).
- `HomeScreen.test.tsx` : le test de la barre rouge vérifiait `StatusBar backgroundColor`, sans
  effet en edge-to-edge ; il vérifie maintenant `StatusBarTint` (même couleur, retirée au départ
  de l'écran) et les icônes claires. Même attente, autre mécanisme.

## Vu sur émulateur (Android 14, edge-to-edge activé)

Chauffeur : accueil (pastille, avatar, curseur, zones des barres), « Argent » (en-tête sans double
marge), centre de sécurité, menu du compte, feuille « Recharger le solde » avec le clavier,
connexion avec le clavier (champ et bouton exactement où ils étaient avant). Client : accueil,
« Votre trajet » avec le clavier, attente d'un chauffeur, feuille d'annulation. Le refus
`ACCOUNT_IS_CLIENT` (DRIVER-SIGNUP-2026-12-18.md) vu au passage sur l'écran de connexion.

**Pas vu** : la conversation de course (il faut une course acceptée, voir le point 1), la barre
rouge de l'accueil bloqué (aucun blocage sur le chauffeur de démonstration ; couverte par le
test), le thème sombre, un vrai téléphone Android 15 ou 16, une tablette.

## Points ouverts

1. **Trouvé en testant, non traité** : sur la pile locale, chaque proposition arrive au chauffeur
   déjà marquée « Le délai de réponse est dépassé. » (5 essais, nouvelle course comprise, même
   après redémarrage du service temps réel) ; la clé de proposition vit pourtant ses 15 s dans
   Redis. La file Odoo du temps réel porte 819 entrées mortes laissées par les suites de tests
   (404 sur des courses annulées par le rollback). Horloges des émulateurs : 36 s de retard.
   Rien ne relie ce défaut au cadre (écran de proposition inchangé), mais je ne l'ai pas prouvé.
   À regarder avant de faire confiance à une course sur émulateur — et à vérifier sur le serveur
   de dev.
2. **Test instable, sans lien** : `services/realtime/test/nearby.test.ts`, « L3-20 -- un
   abonnement plus ancien… » (« aucun minuteur ne doit survivre à unsubscribe() », 7 au lieu de 6)
   a échoué une fois dans `make test`, puis 1 fois sur 5 lancé seul. Aucune modification du
   service temps réel ici. Un test qui échoue une fois sur cinq est un défaut (CLAUDE.md) : à
   traiter à part.
3. iOS : le cadre s'applique aussi (encoche, barre d'accueil) ; pas vu, pas d'appareil.
