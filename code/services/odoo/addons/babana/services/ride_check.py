# « Tout va bien ? » (RIDE-CHECK, 20 décembre) : les seuils, réglés dans Odoo (invariant 5), que le
# service temps réel reçoit avec `ride.started` et applique aux positions de la course -- Odoo ne
# lit aucune position (invariant 1). Zéro coupe un signal ; les deux à zéro, aucun contrôle.
from __future__ import annotations

STOP_SECONDS_PARAM = "babana.ride_check_stop_seconds"
STOP_SECONDS_DEFAULT = 600
DETOUR_METERS_PARAM = "babana.ride_check_detour_meters"
DETOUR_METERS_DEFAULT = 2000
ANSWER_SECONDS_PARAM = "babana.ride_check_answer_seconds"
ANSWER_SECONDS_DEFAULT = 120

QUESTION = "Tout va bien pendant votre course ?"


def _int_param(env, key, default) -> int:
    try:
        return max(0, int(env["ir.config_parameter"].sudo().get_param(key, default)))
    except (TypeError, ValueError):
        return default


def settings_for(ride) -> dict | None:
    """Ce que le service temps réel reçoit pour cette course, ou `None` (contrôle coupé)."""
    env = ride.env
    stop_seconds = _int_param(env, STOP_SECONDS_PARAM, STOP_SECONDS_DEFAULT)
    detour_meters = _int_param(env, DETOUR_METERS_PARAM, DETOUR_METERS_DEFAULT)
    if not stop_seconds and not detour_meters:
        return None
    return {
        "stopSeconds": stop_seconds,
        "detourMeters": detour_meters,
        "answerSeconds": _int_param(env, ANSWER_SECONDS_PARAM, ANSWER_SECONDS_DEFAULT),
        "question": QUESTION,
        "destination": {"latitude": ride.dropoff_latitude, "longitude": ride.dropoff_longitude},
    }
