# FIXED-PRICE — le client paie le prix qu'il a validé (17 décembre 2026)

Demande du maître d'ouvrage :
« For now the app owner want's full transparency on the pricing. He want's the client to pay for
what he saw when ordering a ride except when the user updates the ride once started. Even with the
update the client will still see only what he has to pay before validating the update.
I'll manually put the wait pricing to zero, but you need to rework the end of ride calculation
logic »

## Constat

Le prix final était **recalculé** à la fin de course (L4-15, `compute_final_fare`) : distance
facturée choisie par une bande (parcourue / prévue entre 60 % et 100 % → prévue, sinon
parcourue), attente à la prise en charge et aux arrêts (prévus ou « Arrêt client »), forfaits,
plancher. Le client ne voyait rien de ce recalcul avant la fin. Exemple du matin même, sur
émulateur : devis 775 FCFA, payé 300 FCFA (parcours mesuré presque nul, plancher).

La seule modification d'une course commencée est l'ajout d'un arrêt par le client : nouvelle
cotation, écran « Prix actuel / Nouveau prix », « Confirmer l'arrêt » ; la cotation confirmée
remplace le prix et le détail de la course (`estimated_amount`, `fare_rule_snapshot`). Cet écran
montre déjà le nouveau **total** avant validation : rien à changer côté app.

## Fait

- **Règle du prix final, gelée avec chaque estimation** (`final_fare_mode` dans
  `stop_wait_snapshot`, comme le pas d'arrondi) :
  - `quoted` (défaut) : le prix final est le **dernier prix validé par le client** — le devis à
    la commande, ou la cotation confirmée en ajoutant un arrêt. Ni bande de distance, ni
    attente, ni « Arrêt client » du chauffeur : rien que le client n'ait vu.
  - `measured` : le recalcul de L4-15, inchangé.
- Réglage au back-office : **Paramètres > Babana > Course > Prix final** (« Prix validé par le
  client » / « Recalculé à la fin »), paramètre `babana.final_fare_mode`. Une valeur inconnue
  retombe sur le prix validé. Le changer ne vaut que pour les courses commandées ensuite.
- **Courses déjà commandées ou passées** : leur gel n'a pas la clé, elles gardent le recalcul —
  les courses en cours pendant le déploiement finissent sous la règle de leur commande, et le
  rejeu des courses passées (L4-15, critère 9) donne toujours le même montant.
- Course directe : même règle (elle naît aussi d'une estimation, montrée par le chauffeur).
- Le parcours reste mesuré et rangé (distance, durée, trajet de sécurité L4-16) ; le rapport
  parcourue / prévue figure dans le détail facturé, pour le back-office, sans effet sur le prix.
  Nouvelle source de distance facturée : « Prix validé par le client ». Une course non mesurée
  n'est plus signalée « Prix à vérifier » sous cette règle : le prix n'est plus un repli.
- Données de démonstration (`seed.py`) : même gel, par la même fonction
  (`_quote_pricing_snapshot`).

## Tests

- Vus rouges avant le code (14) : le moteur en mode prix validé (quelle que soit la distance,
  sans attente, rapport de distance conservé, refus sans prix validé, recalcul par défaut) ; la
  fin de course (trajet plus long et attentes et « Arrêt client », trajet plus court, parcours non
  mesuré, arrêt ajouté avec cotation confirmée, encaissement, rejeu ligne à ligne après
  changement de grille et de réglage) ; le gel au devis (défaut, réglage du moment, réglage
  changé ensuite) ; le réglage au back-office. Verts après, avec les tests de L4-15 inchangés
  (`TestComputeFinalFare`, `TestFinalFareAtCompletion`, … : 62 sur 62).
- `test_quote_freezes_its_stops_and_the_stop_and_wait_values` étendu : le gel porte une clé de
  plus (la règle), retirée et vérifiée comme le pas d'arrondi.
- Suite Odoo complète : 0 échec sur 1 343. Un premier passage, lancé pendant l'essai sur
  émulateur, a eu 5 échecs dans `TestRideController` : `SerializationFailure` sur le compteur de
  quota de routage, au moment exact de l'estimation faite à la main (point ouvert 5) ; la classe
  seule, puis la suite entière sans activité parallèle : vertes.
- Tests d'intégration (`test/`, contre le vrai Odoo) : 115 sur 117 ; les deux rouges sont
  l'écart du nom sur l'écran de lancement iOS (`RIDE-CHAT-2026-12-17.md`), sans lien.

## Vu sur les émulateurs (pile locale, grille d'attente encore à 30 FCFA/min)

Course 16662 : devis **575 FCFA** (règle `quoted` gelée) ; « Sur place » puis 4 min 48 s
d'attente avant « Commencer » ; en route, le client ajoute « Akwa Palace » : l'écran montre
« Prix actuel : 575 FCFA » barré et « Nouveau prix : 2 250 FCFA », il confirme ; le chauffeur voit
« Le client a ajouté un arrêt » et l'itinéraire de 19 km ; « Arrêt client » ouvert, puis fin de
course sans avoir roulé (0 km mesuré pour 19,4 km prévus).
- Fin : **2 250 FCFA**, attente facturée 0, source « Prix validé par le client », pas « à
  vérifier ». Sous l'ancienne règle : bande dépassée, prix sur 0 km (plancher) plus attente.
- Client, « Course terminée » : 2 250 FCFA, détail de la cotation confirmée (forfait 200, prise
  en charge 1, distance 1 943, arrêts 100, arrondi 6). Chauffeur, « Montant à encaisser » :
  2 250 FCFA ; encaissement enregistré, facture de 2 250 FCFA.
- Réglage « Prix final » : formulaire des paramètres rendu par Odoo avec ses deux choix (valeur
  courante « Prix validé par le client ») ; **pas ouvert dans un navigateur** — l'extension
  Chrome n'était pas connectée. À ouvrir : Paramètres > Babana > Course.

## Proposition de décision

Je propose D-suivant : **le client paie le dernier prix qu'il a validé** — le devis à la
commande, ou le prix accepté en modifiant la course commencée ; le parcours et l'attente ne le
changent pas. La règle est gelée à l'estimation ; le recalcul de L4-15 reste disponible par
réglage. Remplace, pour les courses commandées sous cette règle, la bande de distance et la
facturation de l'attente de la spécification L4-15 — spécification à corriger si vous le
demandez (je ne l'ai pas modifiée).

## Points ouverts

1. **Course écourtée** : un client qui descend avant l'arrivée paie le prix entier du devis.
   C'est la lecture littérale de la demande ; à confirmer.
2. **Détour demandé de vive voix** : sans arrêt ajouté dans l'app, le chauffeur n'est pas payé du
   détour. Seul l'ajout d'un arrêt par le client change le prix.
3. **Attente** : sous la règle du prix validé, la grille d'attente n'est plus lue du tout ; la
   mettre à zéro ne change rien à ces courses (elle reste lue sous `measured`).
4. Formulation proposée pour la transparence (non faite) : « Prix fixe » sous le montant du devis.
5. **Hors sujet, trouvé en testant** : `POST /api/v1/quote` attrape toute exception et répond
   500. Deux estimations simultanées se disputent le compteur de quota de routage
   (`SerializationFailure`) ; les autres contrôleurs laissent Odoo rejouer (D25), celui-ci
   renvoie « erreur interne » au client. Je propose de relever `PG_CONCURRENCY_EXCEPTIONS_TO_RETRY`
   comme `controllers/incident.py`.

## Revue humaine requise

Moteur de cotation (module sensible) et montant encaissé (lot L5) : à relire avant de
s'appuyer dessus.

## Déploiement

Serveur seulement : **aucune nouvelle version des apps** (elles affichent déjà le montant et le
détail que le serveur décide, invariant 3). Serveur de dev : `git pull`, `-u babana` (réglage,
nouvelle valeur de la source de distance facturée), redémarrage d'Odoo ; rien côté temps réel.
Les courses commandées avant la mise à jour finissent sous le recalcul, celles commandées après
paient le prix validé. La grille d'attente à zéro (fait par le maître d'ouvrage) ne joue plus que
sous `measured`.
