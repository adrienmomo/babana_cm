# CLIENT-PHONE — le chauffeur appelle le numéro vérifié du client (13 décembre 2026)

Demande du maître d'ouvrage : « The driver should have the appeler button with the client verified
phone number ».

## Constat

Le numéro révélé au chauffeur à l'affectation (D42 — `proposal.accepted.clientPhoneNumber`, reprise
`/internal/session/active-ride`) venait de `res.partner.phone`, le champ libre du partenaire. Un
compte créé par téléphone (`_babana_find_or_create_from_phone`, seule inscription des apps) ne
renseigne que `babana_phone`, le numéro vérifié par l'OTP : `phone` restait vide, le numéro partait
à `null`, et le bouton « Appeler » n'apparaissait pas (« absent, jamais inerte », `CallButton`). Vu
sur l'émulateur avec la cliente Awa Test, inscrite par téléphone.

## Fait

`babana.ride._babana_driver_ride_details` (une seule définition pour la proposition et la reprise)
envoie `client_id.babana_phone` : le numéro vérifié, et seulement lui. Un numéro saisi dans `phone`
que personne n'a vérifié n'est jamais donné au chauffeur ; un client sans numéro vérifié : `null`,
pas de bouton (comme avant pour un compte sans numéro). Rien d'autre ne change : révélé à
l'affectation, effacé à la fin de course, côté temps réel et apps.

## Tests

Vus rouges puis verts : `test_client_phone_for_driver.py` (3 : compte créé par téléphone → son
numéro vérifié ; le vérifié l'emporte sur `phone` ; un `phone` non vérifié n'est jamais donné).

Un test existant modifié : `test_internal_controller.py::test_active_ride_for_driver_carries_what_the_app_needs_to_resume`
posait le numéro dans `phone` ; il le pose désormais comme numéro vérifié du compte — ce qu'il
vérifie (la reprise porte le numéro du client) ne change pas, la source du numéro si (demande du
jour). Numéro propre au test : celui d'origine est le numéro vérifié de la cliente de démonstration
dans la base de dev (contrainte d'unicité).

Odoo : suite complète, **1314 tests, 0 échec**.

## Vu sur les émulateurs (13 décembre)

Cliente Awa Test (inscrite par téléphone, +237 6 91 23 45 77), course commandée, acceptée par le
chauffeur 711 : « Appeler le client » est sur le panneau de course (il manquait sur la course
précédente, acceptée avant le correctif) ; le toucher ouvre le composeur sur +237 6 91 23 45 77.
Aucun appel passé ; course annulée ensuite par la cliente (pas de pénalité pour le chauffeur).

## Déploiement

Serveur de dev : redémarrage d'Odoo suffit (aucun champ, aucune donnée). Les apps n'ont pas à
changer : elles affichent déjà le bouton dès qu'un numéro arrive.
