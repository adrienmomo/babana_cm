# AUTO-ARRIVAL — « Sur place » automatique (21 décembre 2026) — proposition, rien n'est construit

Lot 4 de la feuille de route du 20 décembre. Décision du maître d'ouvrage ce jour-là : « Sur
place » **entièrement automatique**, interrupteur du chauffeur actif par défaut, rayon et durée
d'arrêt réglables dans Odoo, « Sur place » seulement (« Commencer » reste un geste). Et : ne rien
construire avant qu'une décision numérotée ne le permette, parce que cela touche à l'invariant 1
et contredit D87 telle qu'elle est écrite.

## Ce que dit le texte aujourd'hui

- **D87** : « "Sur place" est une décision humaine : une écriture (invariant 1). »
- **Invariant 1** : le nombre d'écritures d'une course est borné par le nombre de décisions
  humaines ; n'écrivent jamais position, ETA, distance, compte à rebours.
- **Précédent, L6-21** : l'arrivée à un **arrêt intermédiaire** est déjà détectée par le téléphone
  (`stopDetector.ts`) : le téléphone mesure, les seuils viennent du serveur (Paramètres › Babana),
  l'événement part horodaté et le serveur le borne. Une écriture par arrêt — le nombre d'arrêts,
  lui, a été décidé par un humain.

## Je propose D-suivant

> **« Sur place » peut être déclaré par le téléphone du chauffeur**, quand il est resté
> `babana.auto_arrival_dwell_seconds` à moins de `babana.auto_arrival_radius_m` du point de prise
> en charge, à l'arrêt. Il passe par la même transition que le geste (`action_mark_arrived`) :
> **une écriture par course, jamais plus**, et la transition reste la seule porte (invariant 2).
> L'invariant 1 tient par sa borne — le nombre d'écritures ne dépend ni du temps ni de la
> distance — mais la phrase de D87 « décision humaine » devient « décision humaine, ou constat du
> téléphone selon des seuils du serveur ». Le chauffeur peut couper l'automatisme dans
> Paramètres (actif par défaut) ; le geste glissé reste toujours disponible. « Commencer » ne
> devient jamais automatique.

## Conception si D-suivant est accepté

- **Le téléphone mesure, le serveur décide** (comme L6-21) : rayon, durée d'arrêt et vitesse
  maximale « à l'arrêt » sont des paramètres Odoo (Paramètres › Babana), envoyés avec la course ;
  aucune constante dans l'app (invariants 3 et 5). Valeurs par défaut proposées : **40 m**,
  **20 s**, vitesse d'arrêt existante des arrêts. À ajuster en pilote.
- Mêmes relevés que la capture en course : **aucune cadence GPS de plus** (batterie).
- `POST /rides/{id}/arrived` reçoit `{ automatic: true, occurredAt }` ; la course garde **qui a
  déclaré l'arrivée** (geste ou automatique) — utile le jour où un client conteste un « client
  absent ». Le serveur borne l'heure comme pour les arrêts.
- **L'attente du « client absent » démarre à l'arrivée automatique**, comme après le geste : c'est
  le point sensible (voir risques). Le client reçoit la même notification « Votre chauffeur est
  arrivé ».
- Hors connexion : comme le geste aujourd'hui (« Sur place » non enregistré, réessai au retour du
  réseau), avec l'heure du constat.
- Interrupteur « Sur place automatique » dans Paramètres de Babana Pro, gardé sur le profil
  serveur (comme la langue) pour survivre à une réinstallation.

## Risques à peser avant de numéroter

1. **Un faux « Sur place » lance le délai « client absent ».** Un chauffeur arrêté à un feu à 30 m
   du repère, ou dans un embouteillage devant le point, serait déclaré arrivé. La durée d'arrêt
   limite le risque sans l'annuler. Variante prudente : l'automatisme déclare « Sur place » mais le
   bouton « Client absent » n'apparaît qu'après le délai **et** une confirmation du chauffeur.
2. **Repère mal placé** : le point de prise en charge est un repère sur la carte, souvent à
   quelques dizaines de mètres du client réel. Un rayon trop court ne déclenche jamais ; trop
   long, déclenche trop tôt.
3. **GPS bas de gamme** : précision de 20 à 50 m en ville. Proposer d'ignorer les relevés dont la
   précision annoncée dépasse le rayon (le chat le fait déjà, `CHAT_STOP_MAX_ACCURACY_METERS`).

## Ce qu'il me faut

- **Un numéro pour D-suivant**, ou un refus, ou la variante prudente du risque 1.
- Les valeurs par défaut (40 m, 20 s) à confirmer ou corriger.

Dès que la décision est numérotée dans `01-architecture.md`, la tâche se construit en une
passe : paramètres et transition côté Odoo, contrat, détecteur et interrupteur côté app, tests,
vérification sur émulateur avec une position simulée.
