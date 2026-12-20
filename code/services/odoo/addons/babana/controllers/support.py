# Aide et assistance des deux apps (HELP, 20 décembre) : comment joindre l'agence (Paramètres >
# Babana > Assistance) et les questions fréquentes qui concernent l'appelant -- passager ou
# chauffeur, d'après son compte.
from __future__ import annotations

import logging

from odoo import http

from . import _common
from ..services import support

_logger = logging.getLogger(__name__)


class SupportController(http.Controller):
    @http.route("/api/v1/support", type="http", auth="none", methods=["GET"], csrf=False)
    def get_support(self, **_kwargs):
        try:
            env, user = _common.authenticated_user()
            faq = env["babana.faq"]._babana_for_role(user._babana_role())
            return _common.json_response(
                {
                    "contact": support.contact(env),
                    "faq": [{"id": item.id, "question": item.question, "answer": item.answer} for item in faq],
                },
                200,
            )
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/support")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
