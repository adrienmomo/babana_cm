# Contacts de confiance du client (TRUSTED-CONTACTS, 20 décembre). Un client ne lit et n'efface que
# les siens ; un chauffeur n'en a pas. Aucun SMS ne part d'ici : le téléphone du client envoie.
from __future__ import annotations

import logging

from odoo import http

from . import _common
from ..models.babana_trusted_contact import TrustedContactsLimitReached, normalize_phone

_logger = logging.getLogger(__name__)

_GET = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False}
_WRITE = {"type": "http", "auth": "none", "csrf": False, "readonly": False}


def _client():
    env, user = _common.authenticated_user()
    if user._babana_role() != "client":
        raise _common.AuthenticationFailed("UNAUTHORIZED")
    return env, user


class TrustedContactsController(http.Controller):
    def _list(self, env, user):
        contacts = env["babana.trusted.contact"].sudo().search([("partner_id", "=", user.partner_id.id)])
        return {"contacts": [contact._babana_payload() for contact in contacts]}

    @http.route("/api/v1/me/trusted-contacts", **_GET)
    def list_contacts(self, **_kwargs):
        try:
            env, user = _client()
            return _common.json_response(self._list(env, user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/me/trusted-contacts")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/me/trusted-contacts", methods=["POST"], **_WRITE)
    def add_contact(self, **_kwargs):
        try:
            env, user = _client()
            body = _common.parse_json_body()
            name = body.get("name") if isinstance(body, dict) else None
            phone = normalize_phone(body.get("phone")) if isinstance(body, dict) else None
            if not (isinstance(name, str) and name.strip()) or not phone:
                return _common.error_response("VALIDATION_ERROR", "nom ou numéro invalide", 400)
            contact = env["babana.trusted.contact"]._babana_add(user.partner_id, name=name, phone=phone)
            return _common.json_response({"contact": contact._babana_payload()}, 201)
        except TrustedContactsLimitReached:
            return _common.error_response("TRUSTED_CONTACTS_LIMIT_REACHED", "nombre maximal de contacts atteint", 409)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/trusted-contacts")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/me/trusted-contacts/<int:contact_id>/delete", methods=["POST"], **_WRITE)
    def delete_contact(self, contact_id, **_kwargs):
        try:
            env, user = _client()
            contact = env["babana.trusted.contact"].sudo().search([("id", "=", contact_id), ("partner_id", "=", user.partner_id.id)])
            if not contact:
                return _common.error_response("TRUSTED_CONTACT_NOT_FOUND", "contact inconnu", 404)
            contact.unlink()
            return _common.json_response(self._list(env, user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/trusted-contacts/<id>/delete")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
