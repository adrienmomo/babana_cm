# Retrait de l'encaisse à remettre — 29 novembre 2026

Demande du maître d'ouvrage :

> Remove « Solde à remettre » from the system, we will go with the prepaid balance option.

Question posée avant le code — « désactiver en gardant l'historique » ou « tout supprimer
maintenant » : **tout supprimer maintenant**.

## Ce que cela change pour le métier

- Le client paie toujours le chauffeur en espèces, et l'encaissement se confirme toujours
  (« Encaissement espèces »). Mais cet argent **reste au chauffeur** : il ne doit plus rien à Babana
  sur ses courses.
- Babana se rémunère par la **commission débitée sur le solde prépayé** à chaque fin de course
  (déjà en place depuis le 15 novembre). Un solde sous le minimum empêche de passer en ligne.
- Plus de plafond d'encaisse, plus de mise hors ligne à l'encaissement, plus de remise ni d'écart
  de caisse, plus d'écran « Déclarer une remise ».
- **« Ma caisse » reste** (correction du maître d'ouvrage, même jour : seul le « Solde à
  remettre » devait partir). Elle garde la recette du jour et le graphique jour / semaine / mois ;
  à la place du solde à remettre, **la liste des courses réglées de la période choisie** (vue et
  barre), avec leur montant.

## Je propose D-suivant (à numéroter au débrief, ou non)

**Le solde prépayé est le seul compte du chauffeur.** D8 (compte courant chauffeur avec plafond
d'encaisse bloquant) et D28 (plafond fixe pour la flotte) sont abandonnés ; É3 et la phase 2 de D5
(commission) sont de fait anticipés. `01-architecture.md` §7 et le découpage L5 décrivent encore
l'ancien mécanisme : je ne les ai pas modifiés (règle du dépôt).

## Ce qui a été supprimé

- **Odoo** : modèles `babana.cash.movement`, `babana.cash.remittance`, `babana.cash.discrepancy`,
  `babana.cash.dashboard` ; champs `cash_balance`, `cash_limit`, `cash_limit_reached`,
  `cash_limit_near` du chauffeur ; refus `CASH_LIMIT_REACHED` ; mouvement de compte courant et
  contrôle de plafond dans `action_settle` ; `GET /drivers/me/cash`, `POST /remittances` ; vues,
  menus, règles, droits ; comptes et journal de remise dans l'installation (base neuve).
- **Données** : un script de migration (`migrations/18.0.1.1.0`, première migration du module)
  supprime les cinq tables et les paramètres de caisse à la mise à jour. Vérifié sur la base de
  développement : plus aucune table `babana_cash_*`. **Les comptes et le journal comptables de la
  remise restent** sur une base existante : des écritures passées peuvent les citer.
- **Temps réel** : `cash-guard.ts`, la clé Redis de blocage, les routes internes
  `cash-blocked` / `cash-unblocked`, le refus d'acceptation pour plafond. **Le script Lua
  d'éligibilité du pool passe de 5 à 4 clés** (D26) : à relire, il est voisin de la réservation
  atomique.
- **Contrat** : `remittance.ts`, `DriverCashResponse`, les champs de caisse de la réponse
  d'encaissement, le code d'erreur `CASH_LIMIT_REACHED` — qui figurait dans le catalogue minimal
  exigé par la spécification C-01 (écart assumé, voir ci-dessus).
- **App Chauffeur** : écran « Déclarer une remise » ; dans « Ma caisse », le solde à remettre, la
  marge avant plafond, le bouton de remise et l'historique des remises ; bannière de plafond après
  l'encaissement ; bouton « Faire une remise » du refus de passage en ligne.

## Ce qui a pris leur place

- **L'encaissé du jour et l'activité** se lisent sur les courses réglées (montant final,
  `settled_at`), avec les mêmes bornes de fuseau (D45, tests repris). La tuile de l'accueil ouvre
  toujours « Ma caisse ».
- **Courses de la période** : nouvel endpoint `GET /drivers/me/activity/rides?view=&start=` ; le
  serveur pose les bornes locales de la période (D45), la liste et la barre comptent les mêmes
  courses. Les plus récentes d'abord, au plus 200 (`truncated` au-delà).
- **Refus pour solde insuffisant** : la bascule propose « Recharger mon solde » (ouvre « Solde »).
- **Journal d'audit (L8-09)** : les mouvements d'argent obligatoires étaient ceux du compte courant
  et des remises ; ce sont désormais les **mouvements du solde** et les **demandes de recharge ou de
  retrait** (demande, validation, refus). Tests repris.
- **Habilitations** : « le chauffeur ne touche pas à son solde » et « il ne valide pas sa propre
  remise » portent maintenant sur le solde et sur les demandes de recharge.
- **Bout en bout (L10-01)** : la variante « plafond d'encaisse, blocage, remise » devient
  « commission débitée, solde épuisé, recharge validée à l'agence ».

## Revue humaine requise

Logique financière (lot L5) et script d'éligibilité du pool (D26, voisin de L3-06) : pas de fusion
sans revue.

## Points ouverts

- **Comptabilité** : la remise de caisse produisait une écriture (caisse / créance chauffeur). Rien
  ne la remplace : la facture client part toujours, mais ni la recharge ni la commission ne passent
  en comptabilité. À décider si le solde prépayé doit être comptabilisé.
- **La recharge reste en espèces à l'agence.** Le chauffeur encaisse le client, puis vient recharger
  son solde : c'est voulu (« prepaid balance option »), mais cela fait circuler l'espèce dans les
  deux sens à l'agence.
- **Documents de référence à mettre à jour au débrief** : `01-architecture.md` §7 (D8, D28), le
  découpage L5, les spécifications L5-01 à L5-07 et L9-05.
