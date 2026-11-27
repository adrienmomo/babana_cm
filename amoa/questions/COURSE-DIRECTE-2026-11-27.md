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
