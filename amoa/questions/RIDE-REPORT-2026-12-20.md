# RIDE-REPORT — « Signaler un problème » sur une course (20 décembre 2026)

Lot 2 de la feuille de route du 20 décembre. Sans lui, un objet oublié ou un prix contesté ne
pouvait se dire qu'en appelant quelqu'un, sans trace.

## Fait

- **Apps** : sous chaque course de « Mes courses » (les deux apps), « Signaler un problème ».
  Formulaire commun (`@babana/ui` `RideReportForm`) : la course rappelée (date, départ →
  arrivée), le problème, quelques mots, l'envoi.
  - Passager : objet oublié, prix contesté, comportement du chauffeur, trajet ou détour, autre.
  - Chauffeur : objet trouvé, comportement du client, paiement non reçu, autre.
- **Serveur** : `POST /api/v1/rides/{id}/reports` (contrat `reportRideProblem`). Seuls le client et
  le chauffeur de la course le peuvent ; la course d'un autre répond `RIDE_NOT_FOUND`, comme la
  conversation (D54). Le type est vérifié selon le rôle. Nouveau modèle `babana.ride.report`.
  **La course n'est pas modifiée** (invariant 2) : le signalement est un enregistrement à part.
- **Back-office** : menu Babana › **Signalements** (superviseurs et gestionnaires), filtre « À
  traiter » par défaut et « Objets oubliés ou trouvés » ; onglet « Signalements » sur la fiche de
  la course (visible seulement s'il y en a) ; « Prendre en charge » puis « Marquer résolu ».
- `make seed` : deux signalements de démonstration sur une course réglée du client de démo (objet
  oublié, paiement non reçu), idempotents.

## Pas fait (à arbitrer si utile)

- Le passager ou le chauffeur ne **voit pas la suite** donnée dans l'app (le statut reste dans le
  back-office). Une ligne « Signalé — pris en charge » sous la course serait l'étape suivante.
- Aucune notification à l'agence : la liste « À traiter » est la file. Une alerte (e-mail,
  activité) peut s'ajouter si l'agence la veut.

## Vérifications

- Odoo : `test_ride_report.py` (5 tests : objet oublié du client sans toucher la course, types du
  chauffeur et refus des types de l'autre rôle, course d'un autre inexistante, prise en charge et
  résolution) ; matrice d'habilitations complétée ; suite complète 1400/0. Contrat HTTP réel
  `reportRideProblem` vert.
- Apps : formulaire (2 + 2), lien de l'historique (1 + 1) ; chauffeur 634/634, client 347/347 ;
  lint et typecheck verts.
- **Vu sur émulateur** : « Mes courses » du client (le lien sous chaque course), formulaire avec
  la course rappelée, envoi réel d'un objet oublié (« Signalement envoyé ») ; « Mes courses » du
  chauffeur avec le lien. **Back-office** : liste « Signalements de course » avec ce signalement et
  ceux du seed. Corrigé en route : la course rappelée s'écrivait « 13:07 -- vers Ndokoti », un
  point médian la sépare désormais.
