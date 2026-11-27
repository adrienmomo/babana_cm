-- État de course unifié côté chauffeur (L3-18, D26). Un seul enregistrement Redis par chauffeur
-- (une HASH), remplaçant trois structures distinctes qui portaient chacune un fragment du cycle
-- de vie : la réservation (L3-06), le marqueur d'engagement (L3-07), la session de suivi (L3-09).
-- Toute transition passe par CE script -- aucun écrivain direct ne subsiste ailleurs dans le
-- service (même règle, même vérification que le critère 6 de L3-06 pour le pool).
--
-- Champs de la HASH :
--   state    'reserved' ou 'engaged' (absence de la clé == libre, jamais un état écrit)
--   rideId   posé à l'acceptation ('resolve') ou à la réparation ('force-engage', D44) --
--            jamais avant, et jamais sans l'index inverse qui l'accompagne
--
-- Les échéances restent distinctes (spécification, "le point délicat") : une réservation porte
-- une expiration courte (EXPIRE, action 'reserve') ; un engagement n'expire jamais tout seul
-- (PERSIST, action 'resolve' avec acceptation) -- un embouteillage à Douala ne doit pas remettre
-- au pool un chauffeur qui transporte un client (D26).
--
-- Trois actions, dispatchées par ARGV[1] :
--
-- 'reserve' -- KEYS[1] état, KEYS[2] pool des chauffeurs disponibles (AVAILABLE_DRIVERS_KEY).
--   ARGV[2] driverId, ARGV[3] durée de vie en secondes.
--   Même gate que l'ancien reserve.lua (L3-06), volontairement inchangée : le ZSCORE/ZREM sur le
--   pool reste l'unique section critique qui garantit qu'une seule tentative simultanée réussit
--   (test/concurrency/reservation.test.ts, L3-13, sans modification de ses assertions -- une
--   refonte qui changerait ce mécanisme serait fausse par construction, spécification critère 3).
--   Renvoie 1 si réservé, 0 si le chauffeur n'était pas disponible.
--
-- 'reserve-nearest' -- KEYS[1] pool des chauffeurs disponibles (AVAILABLE_DRIVERS_KEY).
--   ARGV[2] longitude, ARGV[3] latitude du point de prise en charge, ARGV[4] rayon en mètres,
--   ARGV[5] durée de vie de la réservation, ARGV[6] préfixe des clés d'état (RIDE_STATE_KEY_PREFIX),
--   ARGV[7] préfixe des clés de position (POSITION_KEY_PREFIX), ARGV[8] nombre P de candidats
--   préférés, ARGV[9..8+P] candidats préférés DANS L'ORDRE (classés par distance ROUTIÈRE par
--   Odoo, services/approach.py), ARGV[9+P..] chauffeurs à écarter (déjà sollicités pour cette
--   course).
--   Les préférés sont essayés d'abord, dans leur ordre ; chacun passe la même gate qu'un candidat
--   du GEOSEARCH (présent dans le vivier, non écarté, position fraîche) -- un préféré réservé
--   entre-temps par une autre course n'est donc jamais pris deux fois. Ensuite seulement, repli
--   sur le GEOSEARCH à vol d'oiseau : un classement routier périmé ou vide (routage indisponible)
--   ne laisse jamais une course sans chauffeur alors qu'un disponible est dans le rayon.
--   Le serveur choisit le chauffeur (le client ne choisit plus, D10 retiré) : le CHOIX et la
--   RÉSERVATION se font dans ce même script -- jamais un GEOSEARCH en TypeScript suivi d'une
--   réservation, qui laisserait deux courses lire le même « plus proche » (invariant 4). Parcourt le
--   vivier par distance croissante (à vol d'oiseau) et réserve le premier candidat ni écarté ni sans
--   position fraîche, avec la même écriture que 'reserve' (ZREM du vivier, état 'reserved',
--   expiration). L'appartenance au vivier vaut éligibilité (en ligne, habilité, sous le plafond,
--   libre) : c'est le script d'éligibilité qui la tient. Clés d'état et de position dérivées des
--   préfixes, comme 'release' ci-dessous -- les candidats ne sont connus qu'ici.
--   Renvoie le driverId réservé, ou false si personne.
--
-- 'resolve' -- KEYS[1] état, KEYS[2] clé de rideId de la proposition active (proposalRideIdKey),
--   KEYS[3] index inverse rideId -> driverId (rideOwnerKey), utilisé seulement si acceptation.
--   ARGV[2] rideId attendu ('' pour ne pas vérifier -- l'expiration système ne vise pas une
--   course précise), ARGV[3] '1' si acceptation, '0' sinon (refus explicite ou expiration),
--   ARGV[4] driverId (valeur écrite dans l'index inverse -- KEYS[1] porte déjà ce driverId dans
--   son propre nom, mais l'index inverse doit pouvoir le retrouver depuis un rideId seul).
--   Même gate que l'ancien resolve.lua (L3-07) : l'état doit exister et porter 'reserved', et si
--   un rideId est attendu, il doit correspondre. Sur acceptation : passe à 'engaged', pose
--   rideId, PERSIST (retire l'expiration), pose l'index inverse. Sur refus/expiration : efface
--   l'enregistrement (retour à l'état libre). Renvoie 1 si CETTE résolution a pris effet, 0 sinon
--   (déjà résolu, ou rideId ne correspond pas -- acceptation tardive, critère 4 de L3-07).
--
-- 'release' -- KEYS[1] état. ARGV[2] préfixe de l'index inverse (RIDE_OWNER_KEY_PREFIX), pour
--   dériver dynamiquement la clé à effacer à partir du rideId lu dans la HASH -- le seul rideId
--   connu à cet instant est celui déjà écrit ici, jamais reçu en paramètre (fin de course et
--   annulation ne portent que le driverId, jamais le rideId, côté appelant -- même contrat que
--   l'ancien clearEngaged/releaseDriver, tous deux inconditionnels). Efface l'enregistrement
--   entier (retour à l'état libre) et son index inverse s'il existait. Inconditionnel : relâcher
--   un chauffeur déjà libre ne fait rien de plus, même idempotence que l'ancien code.
--
-- 'engage-direct' -- KEYS[1] état, KEYS[2] pool des chauffeurs disponibles (AVAILABLE_DRIVERS_KEY),
--   KEYS[3] index inverse rideId -> driverId (rideOwnerKey). ARGV[2] rideId, ARGV[3] driverId.
--   Course directe (27 novembre) : le chauffeur prend lui-même un client dans la rue. Libre ->
--   engagé en un seul geste, sans passer par 'reserved' : il n'y a pas de proposition à attendre.
--   Refusé (0) si l'état existe déjà -- réservé pour une proposition, ou engagé ailleurs : c'est
--   cette gate qui fait qu'une proposition de l'app et une course directe ne prennent jamais le
--   même chauffeur (invariant 4). Rejoué pour la MÊME course (Odoo qui rejoue sa requête avant
--   d'avoir reçu la réponse), il réussit sans rien changer. Le chauffeur n'a pas besoin d'être
--   dans le vivier (hors ligne, ou position pas encore reçue) : ZREM retire s'il y est -- un
--   retrait, jamais un ajout (le vivier n'a qu'un écrivain, D26). Même écriture que 'resolve'
--   avec acceptation sinon.
--
-- 'force-engage' -- KEYS[1] état, KEYS[2] index inverse rideId -> driverId (rideOwnerKey).
--   ARGV[2] rideId, ARGV[3] driverId (valeur écrite dans l'index inverse, même raison que pour
--   'resolve' ci-dessus). Pose l'état 'engaged' avec rideId et l'index inverse -- un état réparé
--   doit être indiscernable d'un état produit normalement (D44,
--   amoa/questions/REPONSES-2026-08-28.md §3) : avant l'unification (L3-18), un engagement réparé
--   sans suivi était deux structures visiblement incomplètes ; depuis, c'est un seul enregistrement
--   dont rien ne signale qu'il manque le suivi. Seul appelant : la réconciliation (L3-17,
--   critère 7), qui répare un écart contre Odoo -- source de vérité, jamais une réservation
--   disputée. Inconditionnel, comme l'ancien `setEngaged` : ce script est le seul écrivain, sa
--   gate est nulle ici par design, pas par oubli.

local action = ARGV[1]

if action == 'reserve' then
  if redis.call('ZSCORE', KEYS[2], ARGV[2]) == false then
    return 0
  end
  redis.call('ZREM', KEYS[2], ARGV[2])
  redis.call('HSET', KEYS[1], 'state', 'reserved')
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return 1
end

if action == 'reserve-nearest' then
  local preferredCount = tonumber(ARGV[8])
  local excluded = {}
  for index = 9 + preferredCount, #ARGV do
    excluded[ARGV[index]] = true
  end
  local function tryReserve(driverId)
    if excluded[driverId]
      or redis.call('ZSCORE', KEYS[1], driverId) == false
      or redis.call('EXISTS', ARGV[7] .. driverId) == 0
    then
      return false
    end
    local stateKey = ARGV[6] .. driverId
    redis.call('ZREM', KEYS[1], driverId)
    redis.call('HSET', stateKey, 'state', 'reserved')
    redis.call('EXPIRE', stateKey, ARGV[5])
    return true
  end
  for index = 9, 8 + preferredCount do
    if tryReserve(ARGV[index]) then
      return ARGV[index]
    end
  end
  local candidates = redis.call('GEOSEARCH', KEYS[1], 'FROMLONLAT', ARGV[2], ARGV[3], 'BYRADIUS', ARGV[4], 'm', 'ASC')
  for _, driverId in ipairs(candidates) do
    if tryReserve(driverId) then
      return driverId
    end
  end
  return false
end

if action == 'resolve' then
  if redis.call('HGET', KEYS[1], 'state') ~= 'reserved' then
    return 0
  end
  if ARGV[2] ~= '' then
    local activeRideId = redis.call('GET', KEYS[2])
    if activeRideId == false or activeRideId ~= ARGV[2] then
      return 0
    end
  end

  if ARGV[3] == '1' then
    redis.call('HSET', KEYS[1], 'state', 'engaged', 'rideId', ARGV[2])
    redis.call('PERSIST', KEYS[1])
    if ARGV[2] ~= '' then
      redis.call('SET', KEYS[3], ARGV[4])
    end
  else
    redis.call('DEL', KEYS[1])
  end
  return 1
end

if action == 'release' then
  local rideId = redis.call('HGET', KEYS[1], 'rideId')
  redis.call('DEL', KEYS[1])
  if rideId then
    redis.call('DEL', ARGV[2] .. rideId)
  end
  return 1
end

if action == 'engage-direct' then
  if redis.call('EXISTS', KEYS[1]) == 1 then
    if redis.call('HGET', KEYS[1], 'state') == 'engaged' and redis.call('HGET', KEYS[1], 'rideId') == ARGV[2] then
      return 1
    end
    return 0
  end
  redis.call('ZREM', KEYS[2], ARGV[3])
  redis.call('HSET', KEYS[1], 'state', 'engaged', 'rideId', ARGV[2])
  redis.call('SET', KEYS[3], ARGV[3])
  return 1
end

if action == 'force-engage' then
  redis.call('HSET', KEYS[1], 'state', 'engaged', 'rideId', ARGV[2])
  redis.call('PERSIST', KEYS[1])
  redis.call('SET', KEYS[2], ARGV[3])
  return 1
end

return redis.error_reply('action inconnue : ' .. tostring(action))
