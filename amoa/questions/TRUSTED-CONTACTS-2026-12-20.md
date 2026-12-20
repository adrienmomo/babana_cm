# TRUSTED-CONTACTS — contacts de confiance du passager (20 décembre 2026)

Lot 3 de la feuille de route du 20 décembre. Arbitrage du maître d'ouvrage : **partage depuis le
téléphone (sélecteur, WhatsApp, SMS du client), aucun SMS envoyé par le serveur**.

## Fait

**Serveur**

- Nouveau modèle `babana.trusted.contact` (client, nom, numéro, ordre). Numéro normalisé (espaces,
  points, tirets retirés ; `00` devient `+`) puis vérifié au **format international E.164** — un
  proche peut vivre hors du Cameroun. Plafond `babana.trusted_contacts_max` (5 par défaut,
  Paramètres › Babana › **Adresses et contacts du client**, bloc renommé).
- `GET /me/trusted-contacts`, `POST /me/trusted-contacts` (201 ; `VALIDATION_ERROR` 400 ;
  `TRUSTED_CONTACTS_LIMIT_REACHED` 409), `POST /me/trusted-contacts/{id}/delete`
  (`TRUSTED_CONTACT_NOT_FOUND` 404). Client seulement (chauffeur : 401). Effacés avec le compte.
- **Une seule vérité pour le contact d'urgence.** `res.partner.babana_emergency_contact` (L8-04,
  recopié sur un incident) était une colonne qu'aucune app ne pouvait remplir. C'est maintenant le
  **premier contact de confiance** (champ calculé, avec écriture inverse : l'écrire pose ou remplace
  ce premier contact, l'effacer le retire) — le code des incidents, l'anonymisation et leurs tests
  restent inchangés et verts.
- **Migration 18.0.1.2.0** (`migrations/18.0.1.2.0/post-migrate.py`, version du module relevée) :
  la valeur de l'ancienne colonne devient le premier contact (« Contact d'urgence ») des clients qui
  n'en ont pas, puis la colonne est supprimée. Lancée par la mise à jour de la base locale (colonne
  supprimée, 0 ligne à recopier) ; le chemin de recopie a été rejoué dans une transaction annulée
  avec une valeur posée (le contact créé, ordre 0). **Au déploiement : `-u babana`.**
- Contrat `trustedContacts.ts` (`trustedContacts`, `addTrustedContact`, `deleteTrustedContact`),
  erreurs, messages de l'api-client, `docs/contracts/http-api.md`, matrice d'habilitations complétée
  (admin seul en base ; lecture du contact d'urgence en `sudo()` ciblé pour les superviseurs) —
  **à relire, L8-02**.
- `make seed` : deux contacts pour le client de démonstration (le contact d'urgence déjà posé par
  le seed, plus « Maman (démo) »). Idempotent.

**App client**

- Profil › **« Contacts de confiance »** : la liste (le premier marqué « contact d'urgence »), ajout
  par nom et numéro (un numéro refusé dit le format attendu), suppression confirmée.
- Suivi de course › « Partager le trajet » : **avec des contacts**, le sélecteur natif ne s'ouvre
  plus d'emblée ; une carte « Envoyer le lien de suivi » propose, par contact, **WhatsApp** (conversation
  ouverte sur ce numéro, message écrit) et **SMS** (rédigé, envoyé par le client), plus « Autre
  application… » (sélecteur natif). Sans contact, rien ne change. Hors connexion, la liste n'est pas
  lue et le partage reste celui d'avant.

## Points à arbitrer

1. **Choisir dans le répertoire du téléphone** serait plus rapide que taper un numéro, mais demande
   une permission et une dépendance (`expo-contacts` ou équivalent) — non ajoutée, à décider.
2. **Partage automatique au démarrage** de chaque course (comme Uber « Partager automatiquement ») :
   non fait ; il faudrait que le téléphone envoie sans geste, donc soit un SMS du serveur (exclu par
   l'arbitrage), soit une notification à ouvrir. À décider.
3. **Ordre des contacts** : le premier ajouté est le contact d'urgence ; pas encore de moyen d'en
   choisir un autre que de supprimer et rajouter.

## Vérifications

- Odoo : `test_trusted_contacts.py` (6 tests : ordre et numéro normalisé, premier contact = contact
  d'urgence et succession après suppression, plafond réglable, refus des formes invalides,
  effacement de ses seuls contacts et chauffeur 401, effacement avec le compte) ; tests d'incident
  (L8-04), habilitations, suppression de compte : 375/0 puis 355/0 après migration. Suite complète
  **sur base fraîche** (installation neuve, migration comprise) : 1416/1 — le seul échec venait du
  travail RIDE-CHECK alors en cours dans l'arbre (charge utile de `ride.started`), corrigé et revérifié
  sur la même base (103/0) ; `TestInvoice` exclu de la base neuve et passé sur la base de
  développement (piège documenté dans `docs/odoo-pitfalls.md` : le PDF s'interbloque sur une base
  neuve). Les deux tentatives précédentes sur base neuve s'étaient figées sur ce test.
- Contrat HTTP réel : les trois routes vertes contre Odoo redémarré.
- Apps : écran (5), carte de partage (2), suivi (1), profil (1) ; client 375/375, chauffeur
  634/634, api-client 111/111, contrats 202/202 ; lint (deux avertissements préexistants, dans des
  fichiers non touchés) et typecheck verts.
- **Vu sur émulateur** : profil, écran vide, ajout réel de « Maman » (« +237 690 00 05 01 » →
  +237690000501, contact d'urgence), refus de « 699 » avec l'exemple du format ; course réelle
  (chauffeur scripté, comme pour HELMET) : « Partager le trajet » → carte « Envoyer le lien de suivi »
  sans sélecteur natif, « SMS » → Messages ouvert sur le numéro avec le lien rédigé (non envoyé).
  Défaut vu et corrigé : le pictogramme ♥ du profil s'affichait en émoji rouge (forcé en texte).
  **Back-office** : réglage dans le bloc renommé.
