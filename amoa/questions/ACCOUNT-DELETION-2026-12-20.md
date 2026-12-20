# ACCOUNT-DELETION — suppression du compte depuis les apps (20 décembre 2026)

Lot 1 de la feuille de route du 20 décembre. Arbitrage du maître d'ouvrage : **client tout de
suite, chauffeur par l'agence**. Google Play l'exige pour tout compte créé dans l'app (lien web
déjà fourni : https://babana.dev/suppression-compte).

## Fait

**Serveur** — `POST /api/v1/me/delete-account` (sans corps), contrat `deleteMyAccount`
(`DeleteMyAccountResponse`, erreur `ACCOUNT_HAS_ACTIVE_RIDE` 409), `docs/contracts/http-api.md`.

- *Client* : anonymisé et archivé tout de suite (`res_users_deletion.py`). Effacés, comme la page
  publique le promet : nom (« Compte supprimé »), numéro vérifié, e-mail, photo (fichier compris),
  identifiant Google, contact d'urgence, jetons de notification, jetons de session (révoqués) et
  **tracés GPS** de ses courses. Gardés : les courses (sans identité) et ce qui s'y rattache. Le
  compte est archivé, son identifiant public changé : l'ancien jeton d'accès ne vaut plus rien.
  Le numéro, libéré, ouvre un compte neuf.
- *Chauffeur* : une **demande** (`babana.driver.deletion_requested_at`, idempotente : la date reste
  celle de la première), portée par la session (`deletionRequestedAt`). L'agence la voit sur le
  dossier (bandeau, filtre « Suppression demandée ») et clique « Supprimer le compte », **refusé**
  tant qu'une moto est affectée, que le solde n'est pas à zéro, ou qu'une course est en cours —
  le message dit lesquels. Une fois fait : même anonymisation, plus pièces et selfies effacés
  (fichiers compris), dossier passé « Rejeté » avec sa date de suppression ; il reste pour les
  courses et le journal de caisse qui le référencent.
- Une course en cours (ou qui attend un chauffeur) refuse la suppression, dans les deux cas.
- Les fichiers (photo, pièces, selfies) sont effacés du stockage **après le commit** : une
  transaction annulée ne doit pas avoir déjà effacé ce qu'elle référence encore.
- Journal d'audit : `account_deleted`.

**File de l'agence** (`babana_website_intake`, version 18.0.1.2.0) : une demande faite dans
Babana Pro arrive aussi dans « Suppressions de compte », à côté de celles du site (provenance
« Application », identité vérifiée — le chauffeur était connecté —, dossier lié). Le bouton
« Supprimer le compte » y applique les mêmes gardes, puis clôt la demande avec son compte rendu.
**Au déploiement sur le serveur de dev : `-u babana,babana_website_intake`** (nouveaux champs).

**Apps** — Paramètres › Compte › « Supprimer mon compte » :

- Client : ce qui est supprimé, ce qui est gardé (les listes de la page publique, `@babana/ui`
  `AccountDeletionSummary`) ; confirmation « Supprimer définitivement » ; puis déconnexion.
- Chauffeur : mêmes listes (avec pièces et selfies) ; « Demander la suppression », confirmée ;
  ensuite l'écran dit « Demande envoyée » et sa date, relue du serveur à chaque ouverture.
- Une course en cours, ou pas de réseau : le motif est dit, rien ne change.

## Points à arbitrer

1. **Fiche employé du chauffeur** (`hr.employee`) : non touchée — c'est le dossier RH de
   l'entreprise, qui a ses propres durées légales. À traiter à la main par l'agence si besoin.
2. **Messages de course et enregistrements audio** : gardés (la page publique ne promet pas leur
   effacement ; l'audio touche des incidents). Si la politique doit changer, le dire.
3. **Suppression par l'agence d'un compte client demandée sur le site** : la file du site garde son
   traitement manuel (aucun lien vers le compte client) ; un bouton comme celui des chauffeurs
   serait facile à ajouter si l'agence le souhaite.

## Vérifications

- Odoo : `test_account_deletion.py` (13 tests : anonymisation, session sans valeur, numéro
  réutilisable, courses gardées et tracés effacés, refus pendant une course, fichiers effacés après
  le commit seulement, demande chauffeur idempotente, gardes moto/solde, suppression complète par
  l'agence) ; module du site : 2 tests sur une base jetable (demande dans la file une seule fois,
  gardes puis clôture). Suite complète : voir ci-dessous.
- Contrat HTTP réel (`endpoint-coverage`, `deleteMyAccount`) vert contre Odoo redémarré.
- Apps : écrans de suppression (4 + 4), ligne des Paramètres (2) ; chauffeur 613/613, client
  339/339, api-client 111/111, contrats 182/182 ; lint et typecheck verts.
- **Vu sur émulateur** : client — Paramètres › Compte, l'écran, la confirmation (annulée, pour ne
  pas supprimer le client de test) ; défaut vu et corrigé : « Vos documents et vos selfies »
  s'affichait aussi pour un passager (test vu rouge). Chauffeur — demande envoyée pour de vrai,
  « Demande envoyée … le 20/12/2026 », puis annulée en base locale. **Back-office** — fiche du
  chauffeur avec le bandeau de la demande et le bouton « Supprimer le compte » (capture par Chrome
  sans interface, session ouverte sans faire passer le mot de passe). Ce chauffeur a encore sa moto
  et 7 894 FCFA : la suppression y serait refusée, comme le testent les gardes.
