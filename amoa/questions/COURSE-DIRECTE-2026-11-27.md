# Course directe : le chauffeur enregistre un client rencontré dans la rue — 27 novembre 2026

Demande du maître d'ouvrage, 27 novembre.

> Le chauffeur doit pouvoir réserver une course pour un client depuis son propre téléphone, pour ne
> plus perdre les courses des personnes qui n'ont pas l'application.

## Pourquoi

Le chauffeur est salarié (D5) et roule sur une moto de l'entreprise (D6). Un client qui l'arrête
dans la rue est aujourd'hui soit refusé (recette perdue), soit transporté hors application (recette
perdue, espèces jamais portées au compte courant, D8). La course directe ramène cette recette dans
le circuit. Un chauffeur salarié n'a d'intérêt propre à l'enregistrer que par ses points de
priorité : c'est la raison du plafond quotidien ci-dessous plutôt que d'une absence de points.

## Arbitrages du 27 novembre (questions posées avant le code)

| Question | Réponse |
|---|---|
| Identité du client | **Nom seul, obligatoire** (1 à 60 caractères). Pas de numéro, pas de SMS, pas de lien de suivi, pas de reçu |
| La course part-elle au dispatch ? | **Non** : elle tombe directement sur le téléphone du chauffeur qui la saisit |
| Destination | **Obligatoire**, prix fixe calculé par le serveur et affiché avant confirmation |
| Point de prise en charge | **La position GPS actuelle du chauffeur, non modifiable** |
| Frais de prise en charge (D81) | **Aucun** : le chauffeur est déjà là, le terme d'approche vaut zéro — exception à D81 |
| Arrêts | **Saisissables dès la réservation** (même sélecteur que l'app Client), et toujours ajoutables en route |
| Points de priorité | **+1 par course directe terminée, plafonné par jour** — réglage en back-office, **20 par défaut** |
| Chauffeur hors ligne | **La réservation le met en ligne**, après les mêmes contrôles que le passage en ligne (selfie, plafond…) |
| Plafond d'encaisse | **Bloquant**, comme pour une course de l'app (D8) |
| Annulation avant démarrage | **Permise, motif obligatoire (D88), aucun point perdu** |
| Libellé | **« Course directe »** |
| Réseau absent | **En ligne uniquement en v1** : message clair, nouvel essai idempotent. Pas de saisie hors ligne |
| Limite de courses directes par jour | **Aucune** : seuls les points sont plafonnés |
| Déroulé | **Nouvelle transition (aucun) → `assigned`**, « Sur place » déjà posé ; le chauffeur glisse « Commencer », puis tout le reste est inchangé |

## Choix d'implémentation, à confirmer s'ils ne sont pas l'intention

1. **Un partenaire « client direct » par course**, au nom saisi, marqué comme tel et exclu des
   listes et statistiques de clients. Un partenaire unique partagé est impossible : l'index « une
   course active par client » empêcherait deux chauffeurs d'avoir une course directe en même temps.
2. **Pas de note du client par le chauffeur** (D89) sur une course directe : le partenaire ne
   revient jamais, la note ne mesurerait rien.
3. **Champ `origin`** sur la course (`app` / `direct`), filtre et colonne en back-office, part des
   courses directes par chauffeur ; l'écart de distance (`distance_deviation_flagged`) y est
   visible, c'est le seul contrôle sur un client fictif.
4. **Le jour du plafond de points** est le jour calendaire de Douala, comme « encaissé du jour ».
5. **Pool Redis** : la réservation retire le chauffeur du vivier par un script, après le commit
   (D26, D32). Une proposition de l'app arrivée au même instant est refusée par l'index
   `DRIVER_ACTIVE_STATES` et le dispatch passe au chauffeur suivant — chemin à vérifier dans le
   code avant d'écrire, pas à supposer.
6. **Une écriture à la création** (demande et acceptation confondues, une seule décision humaine) :
   invariant 1 tenu.

## Revue humaine requise

La nouvelle transition touche la machine à états (L4-02) : pas de fusion sans revue.

## Ce qui est construit (27 novembre, même séance)

- **Odoo**
  - `babana.ride.origin` (`app` / `direct`), `res.partner.babana_direct_client`, `babana.quote.direct`.
  - Transition `action_create_direct` (aucun → `assigned`, « Sur place » posé, une écriture),
    ajoutée à `ride-state-machine.json` (1 bis, événement métier « course directe ») et à la
    génération L4-10.
  - `POST /drivers/me/direct/quote` : même calcul que `/quote` (`build_quote`), prise en charge
    à zéro, aucune mesure d'approche.
  - `POST /drivers/me/direct/rides` : nom 1–60 caractères, mêmes refus que le passage en ligne,
    `DRIVER_HAS_ACTIVE_RIDE` si une course ou une proposition est en cours ; met le chauffeur en
    ligne. La course et l'engagement temps réel réussissent ensemble ou pas du tout (savepoint,
    compensation par `release_reservation`).
  - Le démarrage d'une course directe lance la mesure du trajet sans client
    (`ride.started` au seul chauffeur) : l'écart de distance reste armé.
  - Plafond quotidien `babana.priority_direct_daily_points_cap` (20), en points, dans le fuseau
    du compte du chauffeur ; une course au-delà n'écrit aucune ligne de journal.
  - Client direct non notable (`RatingNotAllowed`, et `clientRatingAllowed` faux dans
    « Mes courses »).
  - Back-office : colonne « Origine », filtres « Courses directes » / « Courses de
    l'application », regroupement par origine, réglage dans Paramètres › Priorité.
- **Temps réel** : `state.lua` action `engage-direct` (libre → engagé en un script, refusé si
  réservé ou engagé ailleurs, rejouable pour la même course), `/internal/rides/direct-engage`.
  Le test de course contre `reserve-nearest` échoue bien sans la garde (vérifié une fois, sur deux
  connexions — sur une seule, il passait à tort).
- **Contrat** : `direct.ts`, `ActiveRideSnapshot.directClientName`.
- **App Chauffeur**
  - « ＋ Course directe » sur la carte, au repos.
  - Écran de saisie : réticule ou recherche, arrêts, prix du serveur, nom, glisser pour
    confirmer.
  - La course s'ouvre « Sur place » ; ni message, ni « client absent » ; motif « Le client a
    changé d'avis » ; pas d'étoiles au règlement.
  - Le champ de recherche de lieu est passé dans `@babana/ui` (`PlaceSearchField`), partagé
    avec l'app Client.
- **Jeu de démonstration** : une course directe réglée (`make seed`).

## Ce que la vérification sur émulateur a trouvé

1. **Montant du règlement (défaut, pas propre aux courses directes).** Le règlement reprenait
   l'estimation quand `ride.completed` n'arrivait pas, alors que le prix final est recalculé
   à la fin (L4-15). Une course directe n'a pas de client à qui Odoo envoie `ride.completed` :
   1 550 FCFA affichés, 400 dus, encaissement refusé. Corrigé : le montant final vient de la
   réponse de fin de course. Le même trou existait pour une course de l'app dont le message
   arrive en retard. Test d'abord rouge, puis vert.
2. **Note du client au règlement** : affichée pour une course directe, refusée par le serveur.
   Masquée.

## Points à trancher (propositions)

- **Prix montré au client et prix final.** Le chauffeur montre le prix de l'estimation, puis
  le serveur recalcule à la fin sur la distance mesurée (L4-15). Sur un trajet réel l'écart est
  faible. Mais c'est la règle de toutes les courses, et pour une course directe le client ne voit
  que l'écran du chauffeur : à confirmer qu'elle convient aussi ici.
- **Selfie manquant.** La course directe renvoie « Prenez un selfie pour passer en ligne » sans
  proposer de le prendre, contrairement à la bascule. Je propose d'y ajouter le même bouton.

## Hors périmètre, relevé en passant

- **Test instable** : `services/realtime/test/nearby.test.ts`, « L3-20 — un abonnement plus ancien
  dont la réponse Redis revient après un plus récent ne doit jamais lui survivre », a échoué une
  fois sur trois en isolé (7 minuteurs au lieu de 6). Code non touché par cette séance. Signalé,
  pas corrigé : un test instable est un défaut (CLAUDE.md), à traiter dans sa propre tâche.
