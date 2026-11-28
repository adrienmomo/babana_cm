# Parrainage des clients par les chauffeurs (28 novembre, amoa/questions/PARRAINAGE-2026-11-28.md).
# Trois endpoints : le chauffeur lit son code, son lien, son QR code et ses filleuls ; le client lit
# où en est son parrainage et saisit un code. Aucune règle dans les apps (invariant 3) : qui peut
# encore saisir un code, et jusqu'à quand, est dit par le serveur.
from __future__ import annotations

import base64
import logging

from odoo import http

from . import _common
from .share import _share_base_url
from ..models.babana_referral import ReferralError
from ..services import referral as referral_rules

_logger = logging.getLogger(__name__)

_GET_ROUTE = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False, "readonly": True}
_POST_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}

# Taille du QR code rendu (pixels) : lisible à un mètre sur un écran d'entrée de gamme, ~2 Ko.
_QR_SIZE_PX = 360


def _referral_link(code: str) -> str:
    return f"{_share_base_url()}{referral_rules.LINK_PATH_PREFIX}{code}"


def _qr_png_base64(env, value: str) -> str:
    png = env["ir.actions.report"].barcode("QR", value, width=_QR_SIZE_PX, height=_QR_SIZE_PX, quiet=0, barLevel="M")
    return base64.b64encode(png).decode("ascii")


def _client_label(partner) -> str:
    """Ce que le chauffeur voit de son filleul : le nom si le client en a donné un, sinon son
    numéro masqué. Un compte créé par SMS porte son numéro comme nom."""
    phone = partner.babana_phone or None
    name = (partner.name or "").strip()
    if name and name != phone:
        return name.split()[0]
    return referral_rules.mask_phone(phone) or "Client"


def _client_referral_payload(env, user) -> dict:
    Referral = env["babana.referral"].sudo()
    existing = Referral.search([("client_partner_id", "=", user.partner_id.id)], limit=1)
    sponsor = None
    if existing:
        employee_name = existing.driver_id.employee_id.name or ""
        sponsor = {"firstName": employee_name.split()[0] if employee_name.split() else None}
    can_link = not existing and Referral._babana_can_link(user)
    return {
        "sponsor": sponsor,
        "canEnterCode": can_link,
        "enterCodeUntil": _common.iso_datetime(Referral._babana_link_deadline(user)) if can_link else None,
    }


class ReferralController(http.Controller):
    def _dispatch(self, endpoint, handler):
        try:
            env, user = _common.authenticated_user()
            payload, status = handler(env, user)
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans %s", endpoint)
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    # --- GET /drivers/me/referral (driverReferral) -------------------------------------------------

    @http.route("/api/v1/drivers/me/referral", **_GET_ROUTE)
    def driver_referral(self, **_kwargs):
        return self._dispatch("GET /api/v1/drivers/me/referral", self._driver_referral)

    def _driver_referral(self, env, user):
        driver = user._babana_driver()
        if not driver:
            raise _common.AuthenticationFailed("UNAUTHORIZED")
        driver = driver.sudo()
        link = _referral_link(driver.referral_code)
        referrals = env["babana.referral"].sudo().search(
            [("driver_id", "=", driver.id)], limit=referral_rules.APP_LIST_LIMIT
        )
        return {
            "code": driver.referral_code,
            "link": link,
            "qrCodePng": _qr_png_base64(env, link),
            "rewardAmount": referral_rules.reward_amount(env),
            "linkWindowDays": referral_rules.link_window_days(env),
            "summary": {
                "referredCount": driver.referral_count,
                "pendingCount": driver.referral_pending_count,
                "rewardedCount": driver.referral_rewarded_count,
                "earnedTotal": round(driver.referral_earned),
            },
            "referrals": [
                {
                    "id": str(record.id),
                    "clientLabel": _client_label(record.client_partner_id),
                    "linkedAt": _common.iso_datetime(record.linked_at),
                    "state": record.state,
                    "rewardedAt": _common.iso_datetime(record.rewarded_at) if record.rewarded_at else None,
                    "rewardAmount": round(record.reward_amount) if record.state == "rewarded" else None,
                }
                for record in referrals
            ],
        }, 200

    # --- GET /clients/me/referral (clientReferral) -------------------------------------------------

    @http.route("/api/v1/clients/me/referral", **_GET_ROUTE)
    def client_referral(self, **_kwargs):
        return self._dispatch("GET /api/v1/clients/me/referral", self._client_referral)

    def _client_referral(self, env, user):
        if user._babana_role() != "client":
            return _common.error_payload("REFERRAL_NOT_ALLOWED", "un compte chauffeur n'a pas de parrain"), 403
        return _client_referral_payload(env, user), 200

    # --- POST /clients/me/referral (applyReferralCode) ---------------------------------------------

    @http.route("/api/v1/clients/me/referral", **_POST_ROUTE)
    def apply_referral_code(self, **_kwargs):
        return self._dispatch("POST /api/v1/clients/me/referral", self._apply_referral_code)

    def _apply_referral_code(self, env, user):
        body = _common.parse_json_body()
        if not isinstance(body, dict) or not isinstance(body.get("code"), str):
            return _common.error_payload("VALIDATION_ERROR", "code manquant"), 400
        try:
            env["babana.referral"]._babana_link(user, body["code"])
        except ReferralError as exc:
            return _common.error_payload(exc.code, str(exc)), exc.status
        return _client_referral_payload(env, user), 200
