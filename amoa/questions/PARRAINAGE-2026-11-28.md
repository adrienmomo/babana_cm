# Parrainage des clients par les chauffeurs — 28 novembre 2026

Tâche 127 du tableau de suivi (thc-it.cm, projet BABANA) : « Mise en place d'un programme de
parrainage des clients », sous-tâches 128 à 134.

> Développer un système de récompense permettant aux chauffeurs de gagner des avantages lorsqu'ils
> contribuent à l'installation et à l'inscription de nouveaux clients sur Babana.

Les sous-tâches ne portent que des titres. Les points ci-dessous ont été posés avant le code.

## Arbitrages du 28 novembre (questions posées avant le code)

| Question | Réponse |
|---|---|
| Nature de la récompense | **Crédit sur le solde prépayé** du chauffeur (nouveau mouvement « Prime de parrainage ») |
| Quand la prime est acquise | **À la première course réglée du filleul, avec un autre chauffeur que le parrain** |
| Comment le client indique son parrain | **Code saisi, et QR code** affiché par l'app Chauffeur |
| Plafond anti-abus | **Aucun** |

## Choix d'implémentation, à confirmer s'ils ne sont pas l'intention

1. **Prime : 500 FCFA par défaut**, réglable (Paramètres › Babana › Parrainage). 0 met le
   programme en pause : les parrainages restent en attente, rien n'est crédité.
2. **Délai de saisie : 7 jours après l'inscription**, réglable, et seulement tant que le client n'a
   réglé aucune course — c'est cette première course que la prime récompense.
3. **Une course réglée avec le parrain lui-même ne déclenche rien** ; le parrainage attend une
   course avec un autre chauffeur. C'est la seule garde contre les courses fictives, puisqu'il
   n'y a pas de plafond.
4. **Le code** : six caractères sans 0, O, 1, I, L (dictable), un par chauffeur, créé avec la fiche
   et rempli pour les chauffeurs existants à la mise à jour du module. Seul un chauffeur
   **approuvé** peut parrainer ; le code d'un chauffeur suspendu est refusé comme inconnu.
5. **Un client n'a qu'un parrain, pour toujours**, même si le parrainage est annulé.
6. **Le QR code porte un lien** `https://<domaine>/r/<CODE>`, rendu par le serveur (Odoo sait
   produire un QR code, aucune dépendance ajoutée à l'app). Le client le scanne avec l'appareil
   photo de son téléphone.
7. **Annulation au back-office** (gestionnaire), motif obligatoire, tant que la prime n'est pas
   versée. Une prime versée se corrige par un ajustement du solde, comme toute écriture du journal.
8. **Ce que le chauffeur voit de son filleul** : son prénom s'il en a donné un, sinon son numéro
   masqué (`+237 6••••••78`).
9. **Notification push au parrain** quand la prime est versée, sans montant dans le texte (L7-02).

## Invariants

- **Invariant 1** : le rattachement est une décision du client (une écriture). La prime voyage
  dans la transaction de l'encaissement, la décision qui la déclenche — une écriture de plus pour
  le même événement, comme la commission à la fin de course. Rien ne dépend du temps ni de la
  distance.
- **Invariant 3** : qui peut encore saisir un code, et jusqu'à quand, est dit par le serveur ;
  les apps affichent.
- **Invariant 5** : prime et délai sont des paramètres.

## Revue humaine requise

La prime est un mouvement du solde prépayé, créé dans le savepoint de l'encaissement (logique
financière, lot L5) : pas de fusion sans revue.

## Ce qui est construit

- **Odoo**
  - `babana.referral` (parrain, client, code saisi, état `pending` / `rewarded` / `cancelled`,
    course déclenchante, mouvement de prime). Un client par parrainage (contrainte SQL). L'état ne
    change que par la prime ou l'annulation.
  - `babana.driver.referral_code` (unique) et les compteurs du chauffeur.
  - Mouvement de solde `referral` (« Prime de parrainage »), toujours un crédit rattaché à une course.
  - Prime dans le savepoint d'`action_settle`. La notification part après, au commit (D33).
  - `GET /drivers/me/referral` (code, lien, QR code PNG, prime, compteurs, 50 derniers filleuls),
    `GET` et `POST /clients/me/referral`. Quatre nouveaux codes d'erreur : `REFERRAL_CODE_UNKNOWN`,
    `REFERRAL_ALREADY_LINKED`, `REFERRAL_WINDOW_CLOSED`, `REFERRAL_NOT_ALLOWED`.
  - Back-office : menu **Parrainage** (liste des parrainages, **Performances des chauffeurs** en
    tableau croisé et graphique par chauffeur et par état), onglet **Parrainage** sur la fiche
    chauffeur, colonne « Clients parrainés » dans la liste, réglages.
- **Contrat** : `referral.ts`, `WalletMovementType` gagne `referral`.
- **Tests** : `test_referral.py` (31 tests, dont l'atomicité avec l'encaissement), couverture des
  trois endpoints contre le vrai Odoo (`endpoint-coverage.test.ts`).

## Vu à l'écran (émulateurs)

- **App Chauffeur** : « Parrainer un client » montre le QR code, le code (RZFBBP pour Emmanuel Ndoumbè), le partage, les compteurs et la liste des filleuls (prénom ou numéro masqué, annulé, récompensé).
- **App Client** : Nadège (client existant) ne voit pas l'invitation et l'écran dit que le délai est passé. Un nouveau client de test (+237690220399, OTP 000000, créé sur la base de développement) voit l'invitation de l'accueil ; le code saisi en minuscules est accepté : « Parrainé par Emmanuel ». La marge de la bannière a été corrigée à cette occasion.
- **Back-office** : vues vérifiées par la suite de tests et en shell Odoo seulement — **à ouvrir** (menu Parrainage, onglet de la fiche chauffeur, réglages).

## Points ouverts

- **Lien `/r/CODE` sur téléphone** : il ouvre l'export web. Sans App Link natif, le client qui a déjà l'app tape le code. Je propose d'ajouter les App Links Android / Universal Links iOS dans un lot séparé.
- **Pendant le pilote, `WEB_ALLOWED_IPS` ferme `/r/`** au public : le QR code n'est utile qu'une fois l'export web ouvert.
- **Prime par défaut de 500 FCFA** : à confirmer.
- `tsc --noEmit` échoue dans `services/realtime/test` (`internal.test.ts:888`, `outbox.test.ts:449`), des fichiers que ce travail n'a pas touchés.
- Nadège a été déconnectée de l'app Client sur l'émulateur 5554 pendant la vérification.
