# THIRD-PARTY — Course pour un tiers

### Objectif

Permettre au client de commander, depuis l'écran de commande, une course pour une autre personne :
le passager, qui n'a pas de compte, monte à sa place et paie le chauffeur en espèces.

### Contexte

**Écrite le 27 décembre 2026, à la demande du maître d'ouvrage**, à partir de ce qui est construit :
le commit c1db239 (22 décembre), sa relecture `amoa/questions/THIRD-PARTY-2026-12-23.md`, et la
reprise du flux Client sur le modèle de la vidéo Yango du 27 décembre (« Commande à une autre
personne »).

Cette spécification ne tranche pas les trois décisions encore ouvertes dans la relecture du
23 décembre — le principe, ce que voit le chauffeur, la durée de conservation des coordonnées du
passager. Elles restent à numéroter au débrief. Ce qui suit décrit le comportement retenu en
attendant, sans le figer.

Ce que montre la vidéo, et que l'écran reprend :

- le bouton **Commander** ne bouge jamais : même place sur la carte, sur les options, sous le
  panneau du passager et au retour ;
- le choix du passager est un **panneau qui monte du bas** sur l'écran de commande assombri, jamais
  un nouvel écran ; le retour joue le mouvement inverse ;
- une fois le passager choisi, l'écran de commande revient tel qu'il était, avec une **pastille
  « Course pour … ✕ »** juste au-dessus de la barre du bas ; le départ n'est pas redemandé.

Écart assumé à la vidéo : le **nom reste un champ visible et obligatoire** à côté du numéro (Yango
ne demande que le numéro).

Dépend de L6-07 (estimation et commande), L6-21 (arrêts) et FAVORITE-PLACES (adresse Maison).

### Fichiers

- `apps/client/src/screens/QuoteScreen.tsx` — barre fixe, pastille du passager
- `apps/client/src/components/PassengerSheet.tsx` — panneau « Qui monte sur la moto ? »
- `apps/client/src/screens/HomeScreen.tsx` — départ par défaut
- `apps/client/src/sheetDrag.ts` — ce que veut dire un geste relâché
- `apps/client/src/screens/TripScreen.tsx` — ne porte plus le choix du passager
- `apps/client/src/passengers.ts`, `relativeStore.ts` — inchangés : validation du numéro, proches enregistrés
- `docs/third-party-rides.md` — recette sur appareil

### Spécification

**Départ par défaut** (toutes les courses, pas seulement pour un tiers).
- Le départ est la position du téléphone.
- GPS indisponible (permission refusée, localisation coupée, pas de position) : le départ est
  l'adresse enregistrée **Maison** du client, si elle existe. Sinon, « Départ à préciser », comme
  aujourd'hui.
- Une position GPS fraîche, arrivée plus tard, remplace Maison.
- La carte d'erreur de localisation (« Activer ») reste affichée : Maison est un départ par défaut,
  pas une position.

**Écran de commande : la barre du bas.**
- Une barre fixe en bas de l'écran, hors de la zone qui défile : **Commander**, et le bouton
  **Pour quelqu'un d'autre** à sa droite. Le mode de paiement (espèces) est dit dans le bloc du
  montant, plus dans la barre (maître d'ouvrage, 27 décembre).
- Commander garde la même place pendant le chargement de l'estimation, après une erreur, à
  l'expiration, avec ou sans arrêts, avec ou sans passager, panneau ouvert ou fermé.
- La carte, les points du trajet, le montant et le détail du prix défilent au-dessus de la barre.
- Le message d'échec de la commande s'affiche dans la barre, au-dessus de Commander.

**Choix du passager : le panneau « Qui monte sur la moto ? ».**
- Le bouton de la barre ouvre un panneau qui monte du bas, l'écran de commande assombri derrière.
  Toucher le fond, le bouton retour d'Android ou la flèche du panneau le referme sans rien changer.
- Le panneau contient, dans cet ordre : le titre, le rappel « Vérifiez que le passager est
  joignable. Seul le chauffeur affecté recevra ses coordonnées. », le bouton **Contacts** (seulement
  si le sélecteur natif existe), le **nom**, le **téléphone**, les erreurs, l'interrupteur
  « Enregistrer ce passager » (seulement si le stockage sécurisé est disponible), le bouton
  **Valider**, puis les **proches enregistrés**.
- Contacts remplit le nom et le numéro ; le client valide lui-même. Un refus ou un échec du
  sélecteur laisse la saisie manuelle disponible.
- Nom et numéro sont obligatoires ; le numéro est camerounais, 9 chiffres, avec ou sans +237.
  L'application vérifie la forme, le serveur reste juge (invariant 3).
- Toucher un proche enregistré le choisit et referme le panneau. Modifier et Supprimer restent
  disponibles sur chaque proche. Les proches restent sur le téléphone, dans le stockage sécurisé du
  compte.
- Valider referme le panneau et revient à l'écran de commande.

**Après le choix.**
- Une pastille « Course pour {nom} » avec une croix apparaît au-dessus de la barre. La croix revient à
  une course pour soi.
- Le mode de paiement affiché devient « Le passager paie le chauffeur en espèces ».
- Le départ, l'arrivée et les arrêts ne changent pas, et l'estimation n'est pas redemandée : le
  passager ne fait pas partie de l'estimation. Le départ reste modifiable en touchant sa ligne.
- Le passager n'est envoyé qu'à la commande (`createRide`), jamais à l'estimation.

**« Votre trajet »** ne porte plus le choix du passager. Il garde celui reçu de l'écran de
commande et le lui rend.

**Mouvement.**
- Le fond s'assombrit en fondu, le panneau monte. Ni l'un ni l'autre ne part d'un état caché
  (`apps/client/src/motion.ts`, WHITE-SCREEN) : animations du téléphone coupées, le panneau
  s'affiche directement à sa place.
- La pastille entre sans pousser la barre : Commander ne bouge pas.

**Glisser du doigt** (ajouté le 27 décembre, à la demande du maître d'ouvrage).
- La feuille de l'écran de commande se baisse par sa poignée pour voir le trajet sur la carte
  (maître d'ouvrage, 27 décembre) : le départ, les arrêts et l'arrivée restent visibles ; le prix, sa
  validité et son détail glissent sous le bord. Remontée, elle revient entière. Un appui sur la
  poignée bascule aussi, et le lecteur d'écran l'annonce « Agrandir le panneau » ou « Réduire le
  panneau ». La carte, entière sous la feuille, cadre l'itinéraire dans la partie visible. Une
  estimation en échec ou expirée rouvre la feuille. Commander reste dans la barre, hors de la
  feuille. Même feuille que l'accueil (`SlidingSheet`, @babana/ui, sur `@gorhom/bottom-sheet`).
- Le panneau « Qui monte sur la moto ? » se tire vers le bas par sa tête (poignée et titre) : relâché
  assez bas, ou d'un coup de doigt, il se ferme sans rien changer ; sinon il remonte.
- Un geste décide par sa vitesse s'il est rapide, sinon par sa longueur ; trop court et lent, il ne
  décide rien et le panneau revient (`apps/client/src/sheetDrag.ts`).
- La carte ne change jamais de taille : seule la feuille se déplace. Redimensionnée, la carte web
  (Leaflet) ne redessinait plus ses tuiles.

**Inchangé** : contrats, serveur, application Chauffeur, messagerie (titulaire et chauffeur),
historique.

### Critères d'acceptation

1. GPS en erreur et adresse Maison enregistrée : le départ de l'accueil est Maison ; une estimation
   demandée depuis l'accueil part de Maison.
2. GPS en erreur sans adresse Maison : « Départ à préciser », comme avant.
3. Une position GPS arrivée après Maison la remplace.
4. Commander est hors de la zone qui défile, et à la même place avant et pendant le chargement, après une erreur, à l'expiration,
   avec ou sans passager, avec ou sans arrêts.
5. Le bouton « Pour quelqu'un d'autre » ouvre le panneau ; le fond ou la flèche le referment sans
   changer le passager.
6. Contacts remplit nom et numéro sans valider ; un refus affiche « Contact indisponible » et laisse
   la saisie disponible.
7. Un nom vide ou un numéro incomplet est refusé avec « Indiquez un nom et un numéro camerounais
   valide de 9 chiffres. ».
8. Valider avec un nom et un numéro valides referme le panneau, affiche « Course pour {nom} » et ne
   navigue vers aucun autre écran.
9. Toucher un proche enregistré le choisit et referme le panneau.
10. La croix de la pastille revient à une course pour soi.
11. Choisir ou retirer le passager ne redemande pas d'estimation ; la commande porte le passager,
    l'estimation jamais.
12. « Votre trajet » n'affiche plus le choix du passager et rend à l'écran de commande celui qu'il
    a reçu.
13. Feuille de commande baissée, le départ, les arrêts et l'arrivée restent visibles, le prix est dans
    ce qui glisse ; la carte reçoit la hauteur couverte ; une estimation expirée rouvre la feuille ;
    Commander n'est jamais dans la feuille.
14. Le panneau du passager se ferme tiré vers le bas, sans changer le passager ; un glissement trop
    court le laisse ouvert.
15. Les écrans ont été ouverts sur appareil : écran de commande avec et sans passager, panneau
    ouvert, clavier ouvert sur le téléphone, proches enregistrés ; et le panneau sur l'export web.

### Piège

Un panneau animé par `entering` ou parti de l'opacité nulle reste invisible quand le téléphone
coupe les animations (économiseur de batterie) — l'écran blanc du 4 décembre. Le fond passe par le
fondu natif du `Modal`, le panneau par `Appear kind="sheet"`.

Le `Modal` d'Android passe sous la barre de navigation en edge-to-edge : le panneau s'arrête
au-dessus (`SafeAreaView`), et `KeyboardAvoidingView` le remonte au-dessus du clavier.
