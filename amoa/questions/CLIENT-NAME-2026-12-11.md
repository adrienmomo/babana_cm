# CLIENT-NAME — le nom d'un nouveau compte client, demandé après le code (11 décembre 2026)

Demande du maître d'ouvrage : « For new accounts in the client side you must prompt the user to
his name after OTP, stay on that screen and reopen on the same screen until the user adds his
name ».

## Constat

Un compte créé par téléphone (`_babana_find_or_create_from_phone`) prend son numéro pour nom
(`name=phone`). Aucun endpoint ne permettait au client de donner son nom ; l'app n'en demandait
pas.

## Fait

**Contrat (`@babana/contracts`)**
- `AuthenticatedUser.nameRequired` (facultatif, absent = faux) : le client n'a pas encore donné son
  nom. Décidé par le serveur (invariant 3).
- `POST /api/v1/me/name` (`setMyName`) : `{ displayName }` — coupé de ses espaces de bord, 2 à 60
  caractères, au moins une lettre (un numéro n'est pas un nom). Réponse : le profil à jour.
- Code d'erreur `NAME_NOT_EDITABLE` (403) : un chauffeur ne change pas son nom depuis l'app — il
  vient de son dossier, vérifié par l'agence. Message français dans `@babana/api-client`.
- `docs/contracts/http-api.md` à jour ; exercice ajouté à `test/http-contract/endpoint-coverage`.

**Odoo**
- `res.users._babana_name_required()` : client dont le nom est vide ou encore son numéro vérifié
  (`babana_phone`) ; jamais pour un chauffeur. Porté par `_build_user_payload` (session, `GET /me`).
- `POST /api/v1/me/name` : une écriture (le nom du compte), sur le geste du client (invariant 1).
  `readonly=False` sur la route (`auth='none'` est en lecture seule par défaut depuis Odoo 18 —
  piège déjà consigné, retrouvé ici par le test).

**App Client**
- `NameScreen` (« Comment vous appelez-vous ? ») : seul écran monté tant que `nameRequired` — après
  le code, et à chaque réouverture. Aucun bouton pour passer ; « retour » quitte l'app sans
  jamais montrer l'accueil. Le nom envoyé, le profil est relu (`GET /me`) : nom affiché partout.
- `namePending.ts` : ce que le serveur a dit du nom, gardé sur le téléphone — une réouverture hors
  connexion (profil illisible) rouvre quand même sur « Votre nom ». Connecté, le profil fait foi.
  Oublié à la fin de la session.

**Compatibilité** : app nouvelle et serveur ancien — `nameRequired` absent, aucune demande ; app
ancienne (version 5) et serveur nouveau — champ ignoré. Le serveur peut donc être déployé avant ou
après les apps. Les comptes clients **existants** dont le nom est encore leur numéro se verront
demander leur nom à la prochaine ouverture (ils n'en ont pas) — à confirmer si l'on préfère ne
viser que les comptes créés à partir de maintenant.

## Tests

Vus rouges puis verts : Odoo `test_me_name.py` (6 : nouveau compte → `nameRequired` ; nom coupé,
gardé, plus requis ; compte Google déjà nommé ; noms refusés sans écriture ; chauffeur
`NAME_NOT_EDITABLE` ; sans jeton 401) ; Client `NameScreen.test.tsx`, `namePending.test.ts`,
`AppNavigator.test.tsx` (nouveau compte → « Votre nom » seul ; réouverture ; réouverture hors
connexion ; nom donné → accueil). Contrats : règles du nom, `NAME_NOT_EDITABLE`.

Contrats 163, `@babana/api-client` 107, Client 308, Chauffeur 551 ; Odoo `TestMeName` et
`TestMeController` (14) ; intégration `me` et `setMyName` contre Odoo réel ; `make lint` vert.
`make typecheck` : deux erreurs préexistantes, hors de ce changement, dans les tests du service
temps réel (`services/realtime/test/internal.test.ts:888`, `outbox.test.ts:449`, signature de
`zrange` d'ioredis ; fichiers inchangés depuis `cfc13fd`). `make test` non relancé en entier
(reliquats Redis locaux).

## Vu sur l'émulateur Client (11 décembre)

Déconnexion de Nadège, connexion d'un numéro neuf (+237 691 23 45 77, code 000000) : « Comment
vous appelez-vous ? », clavier ouvert, « Continuer » grisé tant que le champ est vide. App tuée et
rouverte : de nouveau cet écran ; « retour » quitte l'app. Nom « Awa Test » donné : l'accueil
s'ouvre, avatar « AT », départ trouvé. (La position gardée du compte précédent avait bien été
effacée à la déconnexion : aucune épingle grise pour le nouveau compte.)

## Déploiement

Le serveur de dev doit recevoir le module Odoo à jour (`-u babana`) pour que la demande de nom
apparaisse dans une prochaine version des apps.
