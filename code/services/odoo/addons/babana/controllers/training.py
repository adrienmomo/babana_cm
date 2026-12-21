# « Se former » dans Babana Pro (TRAINING, 21 décembre) : les fiches de formation, dans la langue
# du chauffeur, et « J'ai compris » sur l'une d'elles.
from __future__ import annotations

import logging

from odoo import http

from . import _common

_logger = logging.getLogger(__name__)

_GET_ROUTE = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False}
# readonly=False : auth='none' est en lecture seule par défaut depuis Odoo 18 (docs/odoo-pitfalls.md).
_POST_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}


class TrainingController(http.Controller):
    def _driver_user(self):
        _env, user = _common.authenticated_user()
        if not user._babana_driver():
            raise _common.AuthenticationFailed("UNAUTHORIZED")
        return user

    @http.route("/api/v1/drivers/me/training", **_GET_ROUTE)
    def list_training(self, **_kwargs):
        try:
            user = self._driver_user()
            cards = user.env["babana.training.card"].sudo().search([])
            return _common.json_response({"cards": [card._babana_payload(user) for card in cards]}, 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/drivers/me/training")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/drivers/me/training/<int:card_id>/read", **_POST_ROUTE)
    def mark_training_read(self, card_id, **_kwargs):
        try:
            user = self._driver_user()
            # Une fiche archivée ne se lit plus : même réponse qu'une fiche inconnue.
            card = user.env["babana.training.card"].sudo().browse(card_id).exists().filtered("active")
            if not card:
                return _common.error_response("TRAINING_CARD_NOT_FOUND", "fiche introuvable", 404)
            card._babana_mark_read(user)
            return _common.json_response({"card": card._babana_payload(user)}, 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/drivers/me/training/<id>/read")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
