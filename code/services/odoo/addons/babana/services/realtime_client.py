# Sens Odoo -> temps réel (L3-17) : la commande réserve le chauffeur le plus proche et lui propose
# la course AVANT toute transition Odoo (`reserve_nearest_and_propose`, services/dispatch.py) ; la fin de course efface le marqueur d'engagement (D26, L3-07). Authentifié
# par REALTIME_SHARED_SECRET -- même secret, même mécanisme que le canal interne prévu par L3-15
# (jamais construit, hors périmètre), pas un second à inventer.
#
# D32 (amoa/questions/REPONSES-2026-08-18.md §4) : tout appel d'ici déclenché APRÈS une transition
# Odoo (clear_engagement, notify_cancellation_async, notify_cash_limit_reached,
# notify_driver_unavailable/notify_driver_available -- J33) part au commit de la transaction
# appelante, jamais pendant -- voir leurs docstrings. Deux fonctions font exception :
# `reserve_nearest_and_propose` PRÉCÈDE délibérément la transition, puisque c'est son résultat qui
# l'autorise (et c'est pour cela que son idempotence D25 a été construite) ; `fetch_ride_measurement`
# (L3-10) est une **lecture pure** appelée avant `in_progress -> completed` -- elle ne modifie
# aucune clé Redis, donc une transaction rejouée ou annulée (D25) n'a rien laissé derrière elle, et
# D32 ne s'y applique pas. Ni l'une ni l'autre n'attend un commit.
#
# Sens temps réel -> Odoo (acceptation, refus, expiration) : PAS ici. Ce module ne porte que les
# appels dont Odoo est l'INITIATEUR -- voir controllers/internal.py pour l'autre sens, reçu plutôt
# qu'émis.
from __future__ import annotations

import logging
import os
import threading

import requests

_logger = logging.getLogger(__name__)

REALTIME_TIMEOUT_SECONDS = 5


class RealtimeUnavailable(Exception):
    """Le service temps réel est injoignable, ou répond de façon inattendue (L3-17). Ne se
    traduit JAMAIS en une transition Odoo appliquée -- services/dispatch.py n'appelle
    action_propose qu'après un succès explicite de reserve_nearest_and_propose (critère 4 : l'échec de
    l'appel au service temps réel ne laisse aucune transition Odoo appliquée)."""


def _base_url() -> str:
    return os.environ["REALTIME_INTERNAL_URL"]


def _headers() -> dict:
    return {
        "X-Realtime-Secret": os.environ["REALTIME_SHARED_SECRET"],
        "Content-Type": "application/json",
    }


def _post(path: str, payload: dict) -> dict:
    try:
        response = requests.post(
            f"{_base_url()}{path}", json=payload, headers=_headers(), timeout=REALTIME_TIMEOUT_SECONDS
        )
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as exc:
        raise RealtimeUnavailable(f"appel au service temps réel {path} en échec") from exc


def reserve_nearest_and_propose(
    *,
    ride,
    client_user,
    radius_meters: int,
    exclude_driver_public_ids: list[str],
    idempotency_key: str,
    acceptance_timeout_seconds: int,
    preferred_driver_public_ids: list[str] | None = None,
) -> dict:
    """Le serveur choisit le chauffeur (le client ne désigne plus personne) : le service temps réel
    réserve le chauffeur disponible le plus proche du point de prise en charge -- d'abord dans
    l'ordre de `preferred_driver_public_ids` (distance routière, services/approach.py), puis à vol
    d'oiseau -- hors `exclude_driver_public_ids`, et lui adresse la proposition -- un seul geste atomique
    (`ride/state.lua`, action `reserve-nearest`). PRÉCÈDE la transition
    `action_propose` (son résultat la désigne), et repose sur la même idempotence (D25).

    `acceptance_timeout_seconds` : le délai laissé au chauffeur (services/dispatch.py,
    `babana.proposal_window_seconds`) -- Odoo en est la seule source, le service n'en a pas d'autre.

    Renvoie `{"outcome": "PROPOSED", "driverId": ..., "expiresAt": ...}` ou
    `{"outcome": "NO_DRIVER_AVAILABLE"}` ; lève RealtimeUnavailable sur une vraie panne."""
    return _post(
        "/internal/reservations/nearest",
        {
            "idempotencyKey": idempotency_key,
            "rideId": ride.public_id,
            "clientUserId": client_user.babana_public_id,
            **ride._babana_driver_ride_details(),
            "radiusMeters": radius_meters,
            "excludeDriverIds": list(exclude_driver_public_ids),
            "preferredDriverIds": list(preferred_driver_public_ids or []),
            "acceptanceTimeoutSeconds": acceptance_timeout_seconds,
        },
    )


def fetch_nearby_drivers(
    *, origin: tuple[float, float], radius_meters: int, limit: int, exclude_driver_public_ids: list[str]
) -> list[dict]:
    """Les chauffeurs disponibles les plus proches du point (à vol d'oiseau), avec leur position :
    `[{"driverId", "latitude", "longitude", "distanceMeters"}, ...]`, par distance croissante.
    Une LECTURE, jamais une écriture Redis -- aucun commit à attendre (D32), même exception assumée
    que fetch_ride_measurement. Sert services/approach.py, qui en mesure la distance routière.
    Lève RealtimeUnavailable sur une vraie panne."""
    body = _post(
        "/internal/drivers/nearby",
        {
            "origin": {"latitude": origin[0], "longitude": origin[1]},
            "radiusMeters": radius_meters,
            "limit": limit,
            "excludeDriverIds": list(exclude_driver_public_ids),
        },
    )
    drivers = body.get("drivers")
    return drivers if isinstance(drivers, list) else []


def fetch_ride_measurement(*, driver_public_id: str) -> dict | None:
    """Relevé de trajet accumulé par le service temps réel pendant la course (L3-10) -- lu par
    `controllers/ride.py::_complete_ride` AVANT la transition `in_progress -> completed`.

    C'est ce que L4-04 dit depuis toujours : « le service temps réel fournit distance parcourue,
    durée écoulée et tracé ». La lecture précède la transition parce que ses valeurs l'alimentent
    (`action_complete(..., measurement=...)`), exactement comme `reserve_nearest_and_propose` précède
    `action_propose`. Une lecture, jamais une écriture Redis : sans risque D25/D32.

    Renvoie `{"distance_meters": int, "duration_seconds": int, "polyline": str}` si une
    accumulation était active, sinon `None` -- service injoignable OU aucune accumulation
    (`measured: false`). Dans les deux cas la fin de course reste possible : Odoo enregistre alors
    « aucun tracé », explicitement (`trip_measured` faux), plutôt qu'une valeur plausible et fausse
    (D30, D43, J24 -- amoa/questions/L6-13.md)."""
    try:
        body = _post("/internal/rides/measurement", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "relevé de trajet injoignable pour le chauffeur %s -- la course se termine sans "
            "distance ni tracé enregistrés (L3-10).",
            driver_public_id,
        )
        return None
    if not body.get("measured"):
        return None
    return {
        "distance_meters": int(body["distanceMeters"]),
        "duration_seconds": int(body["durationSeconds"]),
        "polyline": body.get("polyline") or "",
        # L4-16 : sommets horodatés du tracé, pour l'enregistrement du trajet. Absents d'un
        # service temps réel antérieur : liste vide, jamais une erreur.
        "points": body.get("points") or [],
    }


def engage_direct(*, ride, driver_public_id: str) -> bool:
    """Course directe (27 novembre) : le chauffeur prend lui-même un client dans la rue -- il passe
    en un seul geste de libre à engagé sur cette course (`ride/state.lua`, action `engage-direct` :
    retrait du vivier, état `engaged`, index inverse). Refusé (`False`) s'il est déjà réservé pour
    une proposition ou engagé ailleurs : deux courses ne prennent jamais le même chauffeur
    (invariant 4), une proposition de l'app arrivée au même instant non plus.

    PRÉCÈDE la création de la course, comme `reserve_nearest_and_propose` : c'est son résultat
    qui l'autorise. L'appelant compense par `release_reservation` si la création échoue ensuite
    (controllers/direct.py). Lève RealtimeUnavailable sur une vraie panne -- jamais une course
    directe sans engagement côté temps réel."""
    body = _post(
        "/internal/rides/direct-engage",
        {
            "rideId": ride.public_id,
            "driverId": driver_public_id,
            **ride._babana_driver_ride_details(),
        },
    )
    return bool(body.get("engaged"))


def release_reservation(*, driver_public_id: str) -> None:
    """Compensation (L3-06 critère 4, câblée par cette tâche) : la réservation a réussi côté
    temps réel mais la transition Odoo qui devait suivre a échoué (`action_propose` a levé --
    chauffeur suspendu entre-temps, course déjà annulée, ...). Sans cet appel, le chauffeur
    resterait hors du pool jusqu'à l'expiration de la réservation, sans course correspondante nulle
    part.

    Prend un identifiant public (`str`), pas un recordset `babana.driver` -- appelable depuis un
    fil d'exécution séparé (voir `notify_cancellation_async` ci-dessous), où un recordset lié au
    curseur de la transaction appelante ne serait pas sûr à utiliser.

    Best-effort, volontairement : la vraie erreur métier a déjà été déterminée par l'appelant
    (`services/dispatch.py`) au moment où celui-ci appelle cette fonction -- une seconde panne du
    service temps réel ici ne doit jamais la masquer ni en ajouter une nouvelle. Le filet de
    dernier recours reste l'expiration naturelle de la réservation côté Redis (L3-06, critère 5)."""
    try:
        _post("/internal/reservations/release", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec du relâchement de la réservation pour le chauffeur %s -- elle expirera "
            "d'elle-même (L3-06, critère 5).",
            driver_public_id,
        )


def _clear_engagement_now(driver_public_id: str) -> None:
    """L'appel HTTP réel, best-effort : la fin de course reste appliquée côté Odoo même si cet
    appel échoue, la réconciliation périodique (`driver/reconcile.ts`, critère 7) reste le filet.

    Jamais appelée directement depuis un contrôleur -- toujours derrière un point d'accroche au
    commit (D32) : `clear_engagement()` ci-dessous pour la fin de course, ou le fil de fond de
    `notify_cancellation_async()` (déjà après le commit, voir sa docstring)."""
    try:
        _post("/internal/engagement/clear", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec de l'effacement de l'engagement pour le chauffeur %s -- la réconciliation "
            "périodique corrigera l'écart (L3-17, critère 7).",
            driver_public_id,
        )


def clear_engagement(env, *, driver_public_id: str) -> None:
    """Fin de course (L3-17, critère 6) : efface le marqueur d'engagement côté temps réel --
    sans lui, le chauffeur ne revient jamais dans le pool (D26, l'engagement n'expire jamais tout
    seul, délibérément).

    **D32** (amoa/questions/REPONSES-2026-08-18.md §4) : appelée au COMMIT de la transaction
    Odoo, jamais pendant -- même défaut que `notify_cancellation_async` avant sa correction, en
    plus doux (la réconciliation le rattrape en vingt secondes ; pour l'annulation, il n'y a que
    le TTL de réservation, quarante-cinq secondes, et rien du tout pour l'engagement). Prend
    `env` explicitement : c'est `env.cr.postcommit` qui porte le point d'accroche, pas un détail
    laissé à la discrétion de chaque appelant."""
    env.cr.postcommit.add(lambda: _clear_engagement_now(driver_public_id=driver_public_id))


def _notify_driver_session_now(driver_public_id: str, session_id: str) -> None:
    try:
        _post("/internal/drivers/session", {"driverId": driver_public_id, "sessionId": session_id})
    except RealtimeUnavailable:
        # Best-effort : le téléphone remplacé est de toute façon refusé par Odoo à sa prochaine
        # requête (SESSION_REPLACED) et au prochain renouvellement (famille révoquée).
        _logger.warning("échec de la notification de nouvelle session du chauffeur %s", driver_public_id)


def notify_driver_session(env, *, driver_public_id: str, session_id: str) -> None:
    """Un appareil par chauffeur (15 novembre) : le service temps réel retient la session courante
    et ferme la connexion de l'ancien téléphone (`session.replaced`). Au COMMIT (D32), jamais
    pendant : une connexion annulée ne doit fermer aucune connexion."""
    env.cr.postcommit.add(lambda: _notify_driver_session_now(driver_public_id, session_id))


def notify_cancellation_async(env, driver_public_id: str) -> None:
    """Annulation (L3-17, D32) : relâche la réservation ET efface l'engagement, en tâche de fond
    -- déclenchée au COMMIT de la transaction Odoo, jamais pendant.

    **D32** (amoa/questions/REPONSES-2026-08-18.md §4) : ce fil démon a longtemps démarré pendant
    la transaction d'annulation. Il répond correctement à la question de la latence -- la réponse
    de `/cancel` n'a besoin d'attendre ni le relâchement ni l'effacement, la transition Odoo est
    déjà appliquée quand cette fonction est appelée. Il ne répond pas du tout à celle de
    l'atomicité : si la transaction échoue au commit (D25, rejouée ou finalement annulée), Redis
    avait déjà été modifié pour une annulation qui n'a pas eu lieu -- le chauffeur revient au pool
    avec une course toujours vivante. `env.cr.postcommit` est le point d'accroche qu'Odoo fournit
    pour ça : le fil démon ne le remplace pas, il n'a jamais répondu à la même question.

    `env.cr.postcommit.add(...)` n'exécute son callback qu'après un COMMIT réellement réussi --
    jamais après un ROLLBACK (`sql_db.py::Cursor.rollback` vide `postcommit` sans l'exécuter) --
    et jamais dans un test `TransactionCase`/`HttpCase` dont la transaction n'est jamais vraiment
    commitée (`TestCursor.commit` : "TestCursor ignores post-commit hooks by default")."""
    env.cr.postcommit.add(
        lambda: threading.Thread(
            target=lambda: (release_reservation(driver_public_id=driver_public_id), _clear_engagement_now(driver_public_id=driver_public_id)),
            daemon=True,
        ).start()
    )


def _notify_cash_limit_reached_now(driver_public_id: str) -> None:
    try:
        _post("/internal/drivers/cash-blocked", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec du signalement de plafond d'encaisse pour le chauffeur %s -- il pourrait "
            "rester visible jusqu'à la prochaine tentative (L5-02).",
            driver_public_id,
        )


def notify_cash_limit_reached(env, *, driver_public_id: str) -> None:
    """Plafond d'encaisse franchi (D8, D28, L5-02) : signale au service temps réel qu'il doit
    retirer ce chauffeur du pool ET refuser toute acceptation déjà en vol pour lui -- les deux
    points de blocage que la spécification exige, tous deux obligatoires (une proposition émise
    juste avant le franchissement resterait sinon acceptable). Appelée par
    `babana_ride_state.py::action_settle`, APRÈS la sortie réussie de son savepoint -- jamais
    depuis `babana.driver._babana_apply_cash_limit` elle-même, qui se contente d'écrire
    `is_online` et de renvoyer si le plafond a été franchi (D33, amoa/questions/
    REPONSES-2026-08-19.md §2) : `cr.postcommit` ignore les savepoints, un appel enregistré à
    l'intérieur y survivrait même si ce savepoint précis était annulé.

    **D32** : au COMMIT, jamais pendant -- même raisonnement que `clear_engagement` : la
    disponibilité future de ce chauffeur ne doit changer côté temps réel que si le franchissement
    est réellement acté côté Odoo (une transaction d'encaissement rejouée ou annulée n'a pas fait
    franchir quoi que ce soit)."""
    env.cr.postcommit.add(lambda: _notify_cash_limit_reached_now(driver_public_id=driver_public_id))


def _notify_cash_limit_cleared_now(driver_public_id: str) -> None:
    try:
        _post("/internal/drivers/cash-unblocked", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec du dé-blocage de plafond d'encaisse pour le chauffeur %s -- il resterait "
            "invisible jusqu'à la prochaine tentative (L5-04).",
            driver_public_id,
        )


def notify_cash_limit_cleared(env, *, driver_public_id: str) -> None:
    """Remise de caisse validée, le chauffeur repasse sous le plafond (D8, L5-04, critère
    d'acceptation 5) : symétrique de `notify_cash_limit_reached` -- retire la clé de blocage
    côté temps réel (`cash-guard.ts::unblockForCash`, exportée depuis L5-02 spécifiquement pour
    cet appel) et réintègre le chauffeur au pool géo-indexé s'il redevient éligible (même
    fonction que `clear_engagement`, `reintegrateIfEligible`, jamais un ajout inconditionnel).
    Ne remet jamais `is_online` à vrai côté temps réel ou Odoo -- le blocage retire une
    disponibilité, le lever n'en recrée pas une : le chauffeur redevient visible seulement s'il
    repasse en ligne lui-même.

    Appelée par `babana_cash_remittance.py::action_validate`, APRÈS la sortie réussie de son
    savepoint -- même discipline D33 que `notify_cash_limit_reached`.

    **D32** : au COMMIT, jamais pendant -- une validation rejouée ou finalement annulée n'a pas
    réellement fait repasser le chauffeur sous le plafond."""
    env.cr.postcommit.add(lambda: _notify_cash_limit_cleared_now(driver_public_id=driver_public_id))


def _notify_driver_unavailable_now(driver_public_id: str) -> None:
    try:
        _post("/internal/drivers/unavailable", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec du signalement de non-habilitation pour le chauffeur %s -- il pourrait rester "
            "visible dans le vivier jusqu'à l'expiration de sa position (J33).",
            driver_public_id,
        )


def notify_driver_unavailable(env, *, driver_public_id: str) -> None:
    """Dossier chauffeur non habilité à travailler (D5, D31, D55, J33) : suspension ou rejet côté
    Odoo. Signale au service temps réel qu'il doit retirer ce chauffeur du vivier géo-indexé ET
    refuser toute acceptation déjà en vol pour lui -- même patron que `notify_cash_limit_reached`
    (prompt J33 : « applique-le, ne le réinvente pas »). Appelée par `babana.driver.write()` dès
    qu'un `state` sort de `approved`, à côté du forçage `is_online = False` qui, lui, n'agit que
    côté Odoo.

    **D31** : notifie, ne transitionne rien -- la machine à états d'une course en cours (L4-02)
    n'est pas touchée, une suspension n'interrompt jamais une course (L1-06, critère 5).

    **D32** : au COMMIT, jamais pendant -- la disponibilité de ce chauffeur ne doit changer côté
    temps réel que si la transition d'état est réellement actée côté Odoo (une transaction rejouée
    ou annulée n'a suspendu personne). **D33** : les actions de dossier chauffeur
    (`action_suspend`/`action_reject`/`action_reactivate` et le `write()` qu'elles appellent) ne
    portent aucun savepoint -- vérifié dans le code, comme `notify_ride_started`. L'appel est donc
    enregistré directement après l'écriture."""
    env.cr.postcommit.add(lambda: _notify_driver_unavailable_now(driver_public_id=driver_public_id))


def _notify_driver_available_now(driver_public_id: str) -> None:
    try:
        _post("/internal/drivers/available", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la levée de non-habilitation pour le chauffeur %s -- il resterait invisible "
            "jusqu'à la prochaine tentative, même après s'être redéclaré en ligne (J33).",
            driver_public_id,
        )


def _notify_driver_forced_offline_now(driver_public_id: str) -> None:
    try:
        _post("/internal/drivers/offline", {"driverId": driver_public_id})
    except RealtimeUnavailable:
        _logger.warning("échec du passage hors ligne imposé au chauffeur %s (temps réel)", driver_public_id)


def notify_driver_forced_offline(env, *, driver_public_id: str) -> None:
    """Hors ligne imposé par le serveur (15 novembre) : le service temps réel retire le chauffeur
    du vivier et le lui dit (`session.synced`, `driverOnline: false`) -- son interrupteur repasse
    à « Hors ligne » sans qu'il ait rien fait. Au COMMIT (D32)."""
    env.cr.postcommit.add(lambda: _notify_driver_forced_offline_now(driver_public_id))


def notify_driver_available(env, *, driver_public_id: str) -> None:
    """Réactivation d'un chauffeur suspendu (D5, D31, D55, J33) : lève la non-habilitation côté
    temps réel. Symétrique de `notify_driver_unavailable`, à une différence près voulue par le
    prompt J33 -- elle NE réintègre PAS le chauffeur au vivier (contrairement à
    `notify_cash_limit_cleared`) : « c'est au chauffeur de se redéclarer en ligne » (D7). Appelée
    par `babana.driver.write()` dès qu'un `state` (re)devient `approved` ; sans effet si aucune
    non-habilitation n'était posée (approbation d'une candidature jamais suspendue).

    **D32/D33** : mêmes garanties que `notify_driver_unavailable` -- au commit, hors de tout
    savepoint."""
    env.cr.postcommit.add(lambda: _notify_driver_available_now(driver_public_id=driver_public_id))


def _notify_ride_started_now(
    *, ride_public_id: str, client_user_public_id: str | None, driver_public_id: str, security_notice: str
) -> None:
    try:
        _post(
            "/internal/rides/started",
            {
                "rideId": ride_public_id,
                "clientUserId": client_user_public_id,
                "driverId": driver_public_id,
                "securityNotice": security_notice,
            },
        )
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification ride.started pour la course %s -- le client ne verra pas "
            "le démarrage tant qu'il ne resynchronise pas (L3-11, session.resync).",
            ride_public_id,
        )


def notify_ride_started(
    env, *, ride_public_id: str, client_user_public_id: str | None, driver_public_id: str, security_notice: str = ""
) -> None:
    """Démarrage de course (L3-19, assigned -> in_progress) : pousse `ride.started` (C-02) au
    client déjà abonné (`ride.track`, L3-09) et au chauffeur -- même message, deux destinataires
    (spécification L3-19 : "c'est le même message poussé à deux abonnés différents", même
    raisonnement que `ride.cancelled`, server-to-client.ts). Best-effort, comme les autres appels
    de ce module : la transition Odoo reste appliquée même si cette notification échoue, il n'y a
    ici aucun état à réconcilier (contrairement à l'engagement) -- un client qui rate ce message
    précis retrouve l'état réel à sa prochaine resynchronisation (L3-11) ou à la diffusion
    suivante de `driver.position` qui, elle, continue sans interruption.

    **D32** : au COMMIT, jamais pendant -- une transition annulée ou rejouée (D25) ne doit pas
    avoir déjà annoncé au client que sa course avait démarré. **D33** : `action_start`
    (babana_ride_state.py) ne porte aujourd'hui aucun savepoint (vérifié dans le code, pas
    supposé) -- rien à protéger ici, l'appel est enregistré directement après l'écriture.

    `client_user_public_id` à `None` : course directe, sans compte client -- le message ne va
    qu'au chauffeur, mais l'accumulation du trajet démarre quand même (L3-10) : c'est le seul
    contrôle sur la distance d'une course dont personne d'autre n'a vu le prix."""
    env.cr.postcommit.add(
        lambda: _notify_ride_started_now(
            ride_public_id=ride_public_id,
            client_user_public_id=client_user_public_id,
            driver_public_id=driver_public_id,
            security_notice=security_notice,
        )
    )


def _notify_ride_completed_now(
    *,
    ride_public_id: str,
    client_user_public_id: str,
    driver_public_id: str,
    measured: bool,
    distance_meters: int | None,
    duration_seconds: int | None,
    amount: float,
    breakdown: dict,
) -> None:
    try:
        _post(
            "/internal/rides/completed",
            {
                "rideId": ride_public_id,
                "clientUserId": client_user_public_id,
                "driverId": driver_public_id,
                "measured": measured,
                "distanceMeters": distance_meters,
                "durationSeconds": duration_seconds,
                "amount": amount,
                "breakdown": breakdown,
            },
        )
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification ride.completed pour la course %s -- le résumé de fin "
            "reste inatteignable pour ce client tant qu'il ne resynchronise pas (L3-11).",
            ride_public_id,
        )


def notify_ride_completed(
    env,
    *,
    ride_public_id: str,
    client_user_public_id: str,
    driver_public_id: str,
    measured: bool,
    distance_meters: int | None,
    duration_seconds: int | None,
    amount: float,
    breakdown: dict,
) -> None:
    """Fin de course (L3-19, in_progress -> completed) : pousse `ride.completed` (C-02, D41) au
    client et au chauffeur -- `breakdown` est le détail décomposé GELÉ à la création de la course
    (fare_rule_snapshot, L2-04), jamais recalculé (D41 : "le résumé de fin doit être ce que le
    serveur a écrit"), construit par l'appelant via `services.pricing.round_breakdown_for_wire`.

    Sans lien avec `clear_engagement` (L3-17, appelé séparément par le contrôleur après
    `action_complete`) : cette notification ne touche aucun état Redis, elle ne fait que pousser
    -- D31, "cet émetteur notifie, il ne transitionne rien". Elle ne dépend donc pas de l'ordre
    d'enregistrement des deux appels postcommit, contrairement à ce qu'aurait exigé une
    implémentation qui serait passée par la session de suivi (`tracking/session.ts`) pour
    retrouver les destinataires.

    **D32** : au COMMIT, jamais pendant. **D33** : `action_complete` ne porte aujourd'hui aucun
    savepoint (vérifié dans le code, pas supposé -- contrairement à ce que le lot de nuit
    supposait ; voir amoa/rapport-nuit-J19.md) -- rien à protéger, l'appel est enregistré
    directement après l'écriture."""
    env.cr.postcommit.add(
        lambda: _notify_ride_completed_now(
            ride_public_id=ride_public_id,
            client_user_public_id=client_user_public_id,
            driver_public_id=driver_public_id,
            measured=measured,
            distance_meters=distance_meters,
            duration_seconds=duration_seconds,
            amount=amount,
            breakdown=breakdown,
        )
    )


def _notify_ride_cancelled_now(
    *,
    ride_public_id: str,
    cancelled_by: str,
    reason: str | None,
    notify_client_user_id: str | None,
    notify_driver_id: str | None,
) -> None:
    payload = {
        "rideId": ride_public_id,
        "cancelledBy": cancelled_by,
        "notifyClientUserId": notify_client_user_id,
        "notifyDriverId": notify_driver_id,
    }
    # Pas de motif (l'app Client n'en donne pas) : champ absent, jamais `null` -- refusé en 400
    # jusqu'au 31 octobre, le chauffeur n'apprenait pas l'annulation.
    if reason:
        payload["reason"] = reason
    try:
        _post("/internal/rides/cancelled", payload)
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification ride.cancelled pour la course %s -- le destinataire ne "
            "verra pas l'annulation tant qu'il ne resynchronise pas (L3-11, session.resync).",
            ride_public_id,
        )


def notify_ride_cancelled(
    env,
    *,
    ride_public_id: str,
    cancelled_by: str,
    reason: str | None = None,
    notify_client_user_id: str | None = None,
    notify_driver_id: str | None = None,
) -> None:
    """Annulation (L4-12, amoa/questions/REPONSES-2026-08-28.md §2) : pousse `ride.cancelled`
    (C-02) au SEUL destinataire concerné -- contrairement à `notify_ride_started`/
    `notify_ride_completed` ci-dessus (toujours les deux participants), le destinataire dépend de
    l'acteur, jamais celui qui vient de décider (il le sait déjà). `action_cancel`
    (babana_ride_state.py) connaît `actor_role`, c'est son premier argument -- c'est donc lui qui
    calcule `notify_client_user_id`/`notify_driver_id`, cette fonction ne fait que porter sa
    décision jusqu'au service temps réel, jamais la recalculer (même séparation des
    responsabilités que le reste de ce module : Odoo décide, le service temps réel pousse).

    **D32** : au COMMIT, jamais pendant -- une annulation rejouée ou finalement annulée (D25) ne
    doit pas avoir déjà prévenu qui que ce soit. **D33** : `action_cancel` ne porte aucun
    savepoint (vérifié dans le code, même règle que `notify_ride_started`/`notify_ride_completed`)
    -- rien à protéger, l'appel est enregistré directement après l'écriture."""
    env.cr.postcommit.add(
        lambda: _notify_ride_cancelled_now(
            ride_public_id=ride_public_id,
            cancelled_by=cancelled_by,
            reason=reason,
            notify_client_user_id=notify_client_user_id,
            notify_driver_id=notify_driver_id,
        )
    )


def _notify_driver_arrived_now(
    *, ride_public_id: str, client_user_public_id: str, driver_public_id: str, arrived_at: str, no_show_grace_seconds: int
) -> None:
    try:
        _post(
            "/internal/rides/arrived",
            {
                "rideId": ride_public_id,
                "clientUserId": client_user_public_id,
                "driverId": driver_public_id,
                "arrivedAt": arrived_at,
                "noShowGraceSeconds": no_show_grace_seconds,
            },
        )
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification driver.arrived pour la course %s -- le client le verra à sa "
            "prochaine resynchronisation (ride.track rejoue l'arrivée).",
            ride_public_id,
        )


def notify_driver_arrived(
    env, *, ride_public_id: str, client_user_public_id: str, driver_public_id: str, arrived_at, no_show_grace_seconds: int
) -> None:
    """« Sur place » (`action_mark_arrived`) : pousse `driver.arrived` au client (et aux appareils
    du chauffeur) avec l'heure d'arrivée et le délai de grâce -- les deux écrans comptent l'attente
    depuis la même heure, celle d'Odoo. Best-effort, au COMMIT (D32), comme notify_ride_started."""
    # Datetime Odoo : naïf, déjà en UTC -- même sérialisation que les contrôleurs (D40,
    # controllers/_common.py::iso_datetime) : UTC suffixé « Z ».
    arrived_iso = arrived_at.replace(microsecond=0).isoformat() + "Z"
    env.cr.postcommit.add(
        lambda: _notify_driver_arrived_now(
            ride_public_id=ride_public_id,
            client_user_public_id=client_user_public_id,
            driver_public_id=driver_public_id,
            arrived_at=arrived_iso,
            no_show_grace_seconds=no_show_grace_seconds,
        )
    )


def _notify_ride_unmatched_now(*, ride_public_id: str, client_user_public_id: str) -> None:
    try:
        _post("/internal/rides/unmatched", {"rideId": ride_public_id, "clientUserId": client_user_public_id})
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification ride.unmatched pour la course %s -- le client le verra à sa "
            "prochaine resynchronisation (course à l'état rejected).",
            ride_public_id,
        )


def notify_ride_unmatched(env, *, ride_public_id: str, client_user_public_id: str) -> None:
    """Plus aucun chauffeur à solliciter (services/dispatch.py) : pousse `ride.unmatched` au client,
    qui choisit entre « Réessayer » et « Annuler ». Best-effort, au COMMIT (D32)."""
    env.cr.postcommit.add(
        lambda: _notify_ride_unmatched_now(
            ride_public_id=ride_public_id, client_user_public_id=client_user_public_id
        )
    )


def _schedule_search_widening_now(
    *, ride_public_id: str, ring: int, chain: str, new_round: bool, delay_seconds: int, client_user_public_id: str
) -> None:
    try:
        _post(
            "/internal/rides/widen-search",
            {
                "rideId": ride_public_id,
                "ring": ring,
                "chain": chain,
                "newRound": new_round,
                "delayMs": delay_seconds * 1000,
            },
        )
    except RealtimeUnavailable:
        # Sans élargissement programmé, personne ne rappellerait Odoo : le client attendrait
        # indéfiniment. Il est prévenu tout de suite, comme si les cercles étaient épuisés.
        _logger.warning(
            "élargissement de la recherche non programmé pour la course %s -- le client est prévenu "
            "qu'aucun chauffeur n'est disponible.",
            ride_public_id,
        )
        _notify_ride_unmatched_now(ride_public_id=ride_public_id, client_user_public_id=client_user_public_id)


def schedule_search_widening(
    env, *, ride_public_id: str, client_user_public_id: str, ring: int, chain: str, new_round: bool, delay_seconds: int
) -> None:
    """Personne dans le cercle courant (services/dispatch.py) : confie au service temps réel la
    recherche dans le cercle `ring`, dans `delay_seconds` -- il rappellera
    /api/internal/rides/{id}/widen-search par sa file persistante. Au COMMIT (D32) : une recherche
    annulée par un rejeu ne doit rien programmer."""
    env.cr.postcommit.add(
        lambda: _schedule_search_widening_now(
            ride_public_id=ride_public_id,
            ring=ring,
            chain=chain,
            new_round=new_round,
            delay_seconds=delay_seconds,
            client_user_public_id=client_user_public_id,
        )
    )


def _notify_stop_added_now(*, ride_public_id: str, driver_public_id: str, stops: list) -> None:
    try:
        _post(
            "/internal/rides/stop-added",
            {"rideId": ride_public_id, "driverId": driver_public_id, "stops": stops},
        )
    except RealtimeUnavailable:
        _logger.warning(
            "échec de la notification ride.stop.added pour la course %s -- le chauffeur a reçu "
            "le push, et retrouvera les arrêts à sa prochaine resynchronisation (L3-11).",
            ride_public_id,
        )


def notify_stop_added(env, *, ride_public_id: str, driver_public_id: str, stops: list) -> None:
    """Arrêt ajouté par le client en cours de course (L4-14) : pousse `ride.stop.added` (C-02)
    au SEUL chauffeur, avec la liste à jour des arrêts prévus -- le client, qui vient de
    confirmer, le sait déjà. **D32** : au commit, jamais pendant ; **D33** :
    `action_confirm_added_stop` ne porte aucun savepoint."""
    env.cr.postcommit.add(
        lambda: _notify_stop_added_now(
            ride_public_id=ride_public_id, driver_public_id=driver_public_id, stops=stops
        )
    )
