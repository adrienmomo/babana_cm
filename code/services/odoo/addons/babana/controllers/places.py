# Adresses enregistrées du client (FAVORITE-PLACES, 20 décembre) : Maison, Travail, lieux nommés.
# Un client ne lit et n'efface que les siennes ; un chauffeur n'en a pas.
from __future__ import annotations

import logging
import math

from odoo import http

from . import _common
from ..models.babana_client_place import PlaceNotFound, PlacesLimitReached

_logger = logging.getLogger(__name__)

_GET = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False}
_WRITE = {"type": "http", "auth": "none", "csrf": False, "readonly": False}


def _client():
    env, user = _common.authenticated_user()
    if user._babana_role() != "client":
        raise _common.AuthenticationFailed("UNAUTHORIZED")
    return env, user


def _coordinate(value, bound):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and -bound <= value <= bound


class PlacesController(http.Controller):
    def _list(self, env, user):
        places = env["babana.client.place"].sudo().search([("partner_id", "=", user.partner_id.id)])
        return {"places": [place._babana_payload() for place in places]}

    @http.route("/api/v1/me/places", **_GET)
    def list_places(self, **_kwargs):
        try:
            env, user = _client()
            return _common.json_response(self._list(env, user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/me/places")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/me/places", methods=["POST"], **_WRITE)
    def save_place(self, **_kwargs):
        try:
            env, user = _client()
            body = _common.parse_json_body()
            if not isinstance(body, dict):
                return _common.error_response("VALIDATION_ERROR", "corps JSON invalide", 400)
            kind, name, label = body.get("kind"), body.get("name"), body.get("label")
            landmark, place_id = body.get("landmark"), body.get("id")
            valid = (
                (place_id is None or (isinstance(place_id, int) and not isinstance(place_id, bool) and place_id > 0))
                and kind in ("home", "work", "other")
                and isinstance(label, str) and label.strip()
                and _coordinate(body.get("latitude"), 90) and _coordinate(body.get("longitude"), 180)
                and (landmark is None or isinstance(landmark, str))
                and (kind != "other" or place_id is not None or (isinstance(name, str) and name.strip()))
                and (name is None or isinstance(name, str))
            )
            if not valid:
                return _common.error_response("VALIDATION_ERROR", "adresse invalide", 400)
            place = env["babana.client.place"]._babana_save(
                user.partner_id, kind=kind, name=name, label=label,
                latitude=float(body["latitude"]), longitude=float(body["longitude"]), landmark=landmark,
                place_id=place_id,
            )
            return _common.json_response({"place": place._babana_payload()}, 200 if place_id else 201)
        except PlaceNotFound:
            return _common.error_response("PLACE_NOT_FOUND", "adresse inconnue", 404)
        except PlacesLimitReached:
            return _common.error_response("PLACES_LIMIT_REACHED", "nombre maximal d'adresses atteint", 409)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/places")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/me/places/<int:place_id>/delete", methods=["POST"], **_WRITE)
    def delete_place(self, place_id, **_kwargs):
        try:
            env, user = _client()
            place = env["babana.client.place"].sudo().search([("id", "=", place_id), ("partner_id", "=", user.partner_id.id)])
            if not place:
                return _common.error_response("PLACE_NOT_FOUND", "adresse inconnue", 404)
            place.unlink()
            return _common.json_response(self._list(env, user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/places/<id>/delete")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
