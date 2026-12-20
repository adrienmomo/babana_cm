# RIDE-CHECK — « Tout va bien ? » pendant la course (20 décembre 2026)

Lot 3 de la feuille de route du 20 décembre (l'équivalent du RideCheck d'Uber). Défauts annoncés
au plan et non contestés : seuils réglables dans Odoo, question « Tout va bien ? » au passager,
puis un incident pour l'agence.

## Fait

**Ce qui déclenche la question** — deux signaux lus par le service temps réel sur les positions
du chauffeur pendant la course (jamais par Odoo, invariant 1) :

- **arrêt prolongé** : la moto ne quitte pas un cercle de 50 m (`RIDE_CHECK_STATIONARY_RADIUS_METERS`,
  tolérance du GPS, variable d'environnement) pendant `babana.ride_check_stop_seconds` (600 s par
  défaut) ;
- **détour** : la moto s'éloigne de la destination de `babana.ride_check_detour_meters` (2 000 m)
  au-delà du point le plus proche qu'elle en ait atteint. Mesure à vol d'oiseau, volontairement :
  l'itinéraire voiture n'est pas celui d'une moto (É8), un écart à l'itinéraire crierait au loup.

Une fois par motif et par course. Zéro coupe un signal ; les deux à zéro, rien n'est envoyé au
service. Réglages : Paramètres › Babana › **Sécurité en course** (avec le délai de réponse,
`babana.ride_check_answer_seconds`, 120 s).

**Chemin** — Odoo envoie les seuils et la destination avec `/internal/rides/started` (course avec
client seulement ; une course directe n'a pas de passager à interroger). Le service garde l'état dans
un HASH Redis par chauffeur (`babana:ride:check:<id>`, reprise après redémarrage, effacé à la fin ou à
l'annulation avec l'accumulation). Nouveau message `ride.check` (question du serveur, motif, délai) ;
réponse `ride.check.answer` (`safe`).

**Passager** — sur le suivi, une carte « Tout va bien pendant votre course ? » avec le motif en
clair, « Tout va bien » et « J'ai besoin d'aide ». L'aide déclenche l'alerte **par le même chemin que
le bouton Urgence** (position et heure d'origine en file locale, `POST /rides/{id}/incidents`,
contact d'urgence prévenu) ; la réponse part dans les deux cas, l'alerte automatique n'a plus lieu.

**Sans réponse** — à l'échéance (vérifiée à la position suivante du chauffeur), le service appelle
Odoo par sa **file sortante persistante**, nouveau type `ride-check` :
`POST /api/internal/rides/{id}/ride-check-alert` crée un incident « Arrêt prolongé, client sans
réponse » ou « Détour, client sans réponse », déclenché par « Contrôle automatique », dans la même
liste Incidents que le bouton Urgence. Un seul par motif et par course (identifiant d'entrée
`ride-check:<course>:<motif>`, et Odoo rend le même s'il existe). La course n'est pas modifiée.

## Écart à relire

**Un quatrième type dans la file sortante du service temps réel** (`OUTBOX_ENTRY_TYPES`). La liste est
volontairement fermée (`amoa/questions/L3-12.md`), et son test l'énumère ; `dispatch-widen` y était
entré le 31 octobre sur demande produit, de la même façon. Ici : une alerte de sécurité ne doit pas se
perdre si Odoo ne répond pas à l'instant. Borne de l'invariant 1 : au plus deux écritures par course,
déclenchées par l'absence de réponse du passager à une question — jamais par la durée ou la distance
elles-mêmes. Le test d'énumération est mis à jour avec ce renvoi. Si cette lecture de l'invariant ne
convient pas, l'alternative est de n'alerter que sur « J'ai besoin d'aide » (geste humain) et de
renoncer à l'alerte sans réponse.

## Points à arbitrer

1. **Le chauffeur n'est pas interrogé.** Uber le fait aussi ; ici la moto a souvent une raison de
   s'arrêter (embouteillage, essence). À ajouter si l'agence le souhaite.
2. **Les seuils par défaut** (10 min, 2 km, 2 min) sont des propositions : à Douala, un
   embouteillage de dix minutes n'est pas rare. Réglables sans nouvelle version.
3. **Une course reprise après relance de l'app** reçoit encore la question (elle vient du serveur),
   mais une question posée pendant que l'app était fermée n'est pas rejouée : l'alerte sans réponse
   part alors à l'échéance, ce qui est le comportement voulu.

## Vérifications

- Service temps réel : `test/ride-check.test.ts` (7 tests contre un Redis réel : arrêt déclenché
  après le délai et pas avant, bruit GPS dans le cercle sans effet, une moto qui roule ne déclenche
  rien, zéro coupe, détour mesuré depuis le point le plus proche atteint, alerte une seule fois à
  l'échéance et à la position du moment, seul le client de la course lève la question, fin de
  course efface) ; `internal.test.ts` (+1 : seuils posés par `ride.started`, effacés par la fin,
  aucun sans client) ; énumération de la file sortante mise à jour. Suite du service 324/0.
- Odoo : `test_internal_controller.py` (+3 : secret partagé, une alerte par motif et par course sans
  toucher la course, refus d'un motif inconnu ou d'une position absente, course inconnue 404),
  `test_ride_state_machine.py` (seuils par défaut et destination envoyés avec `ride.started` ;
  rien quand les deux signaux sont à zéro), `test_realtime_commit_hook.py` (+1 : `rideCheck`
  transmis ; absent sinon, la charge d'avant reste identique). **Base fraîche** : 1416/1 — l'échec
  était ce test d'accroche, qui attendait la charge exacte d'avant ; corrigé en n'envoyant
  `rideCheck` que s'il existe, revérifié 103/0 sur la même base.
- App client : suivi (+2 : la question et son motif, « Tout va bien » répond et ferme ; « J'ai besoin
  d'aide » répond et alerte par `triggerIncident`) ; client 377/377, chauffeur 634/634, contrats
  202/202, carte des messages temps réel vérifiée ; lint (avertissements préexistants) et typecheck
  verts.
- **Vu de bout en bout**, avec des seuils courts posés le temps de l'essai (30 s, détour coupé, 40 s
  pour répondre ; remis par défaut ensuite) et un chauffeur scripté immobile :
  1. première course, app client déconnectée du service (redémarré pour l'essai) : la question n'a
     trouvé personne, **l'incident « Arrêt prolongé, client sans réponse » est arrivé à l'échéance**
     par la file sortante — fiche vue au back-office, « Contrôle automatique », avec le contact
     d'urgence du client recopié (son premier contact de confiance) ;
  2. seconde course, app connectée : la carte « Tout va bien pendant votre course ? — La moto est
     arrêtée depuis un moment. », « Tout va bien » touché, **aucun incident** une minute plus tard.
- **À signaler (hors lot)** : après un redémarrage du service temps réel, l'app client est restée
  « Hors ligne » sans se reconnecter jusqu'à sa relance — à regarder (reconnexion du client WS).
