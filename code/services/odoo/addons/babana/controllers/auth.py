# Contrôleur d'authentification (L1-01, L1-02, D4). Trois routes publiques du contrat C-01 :
# elles s'authentifient par le jeton transmis dans le corps, jamais par l'en-tête Authorization
# (amoa/questions/L1-02.md -- /auth/refresh existe précisément pour le cas où l'accessToken en
# en-tête serait expiré).
from __future__ import annotations

import json
import logging
import os
import time
import uuid

import jwt
from odoo import SUPERUSER_ID, http
from odoo.http import request

from . import _common
from ..models.babana_driver import DriverCandidacyRateLimited
from ..models.babana_driver_document import PROFILE_PHOTO_MIME_TYPES
from ..models.babana_token import TokenExpired, TokenNotFound, TokenReused
from ..models.res_users import AccountIsClient
from ..models.res_users_deletion import AccountHasActiveRide
from ..services import i18n, priority, storage
from ..services.google_identity import InvalidGoogleToken, verify_google_id_token

_logger = logging.getLogger(__name__)

ACCESS_TOKEN_TTL_SECONDS = 3600

# readonly=False explicite sur les trois routes : auth='none' est readonly par défaut depuis
# Odoo 18 (support des répliques de lecture), et les trois écrivent (création d'utilisateur,
# rotation ou révocation de jeton). Sans ce paramètre, l'écriture échoue silencieusement avec
# ReadOnlySqlTransaction -- trouvé en implémentant L1-01.
_PUBLIC_AUTH_ROUTE = {
    "type": "http",
    "auth": "none",
    "methods": ["POST"],
    "csrf": False,
    "readonly": False,
}


def _json_response(payload, status=200):
    return request.make_response(
        json.dumps(payload),
        status=status,
        headers=[("Content-Type", "application/json")],
    )


def _error_response(code, message, status):
    return _json_response({"error": {"code": code, "message": message, "details": None}}, status)


def _superuser_env():
    # auth='none' lie la requête à uid=None (ir_http._auth_method_none) : env.user y est un
    # recordset vide, ce que plusieurs hooks internes d'Odoo (hr, mail) n'acceptent pas dans
    # leurs propres surcharges de create()/write(). .sudo() seul ne change pas env.uid --
    # nécessaire de rebasculer sur un utilisateur réel avant toute écriture.
    return request.env(user=SUPERUSER_ID)


class AuthController(http.Controller):
    @http.route("/api/v1/auth/google", **_PUBLIC_AUTH_ROUTE)
    def google_auth(self, **_kwargs):
        try:
            return self._google_auth()
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/auth/google")
            return _error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _google_auth(self):
        body = _parse_json_body()
        if body is None:
            return _error_response("VALIDATION_ERROR", "corps JSON invalide", 400)

        id_token = body.get("idToken")
        role = body.get("role")
        if not isinstance(id_token, str) or not id_token:
            return _error_response("VALIDATION_ERROR", "idToken manquant ou vide", 400)
        if role not in ("client", "driver"):
            return _error_response(
                "VALIDATION_ERROR", "role doit valoir 'client' ou 'driver'", 400
            )

        try:
            claims = verify_google_id_token(id_token)
        except InvalidGoogleToken as exc:
            _logger.info("jeton Google rejeté : %s", exc)
            return _error_response("INVALID_GOOGLE_TOKEN", "jeton Google invalide", 401)

        env = _superuser_env()
        try:
            user = env["res.users"]._babana_find_or_create_from_google(
                sub=claims["sub"],
                email=claims.get("email"),
                name=claims.get("name"),
                role=role,
                ip_address=request.httprequest.remote_addr,
            )
        except DriverCandidacyRateLimited as exc:
            return _error_response("RATE_LIMITED", str(exc), 429)
        except AccountIsClient as exc:
            return _error_response("ACCOUNT_IS_CLIENT", str(exc), 409)

        refresh_token = env["babana.token"]._issue_family(user)
        session = _build_session(user, refresh_token, picture=claims.get("picture"))
        return _json_response(session, 200)

    @http.route("/api/v1/auth/refresh", **_PUBLIC_AUTH_ROUTE)
    def refresh(self, **_kwargs):
        try:
            return self._refresh()
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/auth/refresh")
            return _error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _refresh(self):
        body = _parse_json_body()
        if body is None:
            return _error_response("VALIDATION_ERROR", "corps JSON invalide", 400)

        refresh_token = body.get("refreshToken")
        if not isinstance(refresh_token, str) or not refresh_token:
            return _error_response("VALIDATION_ERROR", "refreshToken manquant ou vide", 400)

        env = _superuser_env()
        try:
            user, new_refresh_token = env["babana.token"]._rotate(refresh_token)
        except TokenNotFound:
            return _error_response("UNAUTHORIZED", "jeton de renouvellement inconnu", 401)
        except TokenReused:
            _logger.warning("jeton de renouvellement réutilisé -- famille révoquée")
            return _error_response("TOKEN_REVOKED", "jeton de renouvellement révoqué", 401)
        except TokenExpired:
            return _error_response("TOKEN_EXPIRED", "jeton de renouvellement expiré", 401)

        session = _build_session(user, new_refresh_token)
        return _json_response(session, 200)

    @http.route("/api/v1/auth/logout", **_PUBLIC_AUTH_ROUTE)
    def logout(self, **_kwargs):
        try:
            return self._logout()
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/auth/logout")
            return _error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _logout(self):
        body = _parse_json_body()
        if body is None:
            return _error_response("VALIDATION_ERROR", "corps JSON invalide", 400)

        refresh_token = body.get("refreshToken")
        if not isinstance(refresh_token, str) or not refresh_token:
            return _error_response("VALIDATION_ERROR", "refreshToken manquant ou vide", 400)

        _superuser_env()["babana.token"]._revoke(refresh_token)
        return _json_response({"revoked": True}, 200)

    # GET /me (D35, 22 août) : seule route de ce contrôleur authentifiée par en-tête Bearer
    # plutôt que par un jeton transmis dans le corps -- même mécanisme que tout autre endpoint
    # métier (_common.authenticated_user), pas les trois routes ci-dessus.
    @http.route("/api/v1/me", type="http", auth="none", methods=["GET"], csrf=False)
    def me(self, **_kwargs):
        try:
            _env, user = _common.authenticated_user()
            return _common.json_response(_build_user_payload(user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/me")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    # POST /me/name (11 décembre) : le client donne son nom -- demandé après la connexion par
    # téléphone, tant que `nameRequired`. Un chauffeur ne le change pas : son nom vient du dossier.
    # `readonly=False` : une route `auth='none'` est en lecture seule par défaut depuis Odoo 18
    # (docs/odoo-pitfalls.md), et celle-ci écrit.
    @http.route("/api/v1/me/name", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def set_my_name(self, **_kwargs):
        try:
            _env, user = _common.authenticated_user()
            if user._babana_role() == "driver":
                return _common.error_response(
                    "NAME_NOT_EDITABLE", "le nom d'un chauffeur vient de son dossier", 403
                )
            body = _common.parse_json_body()
            name = user._babana_clean_name(body.get("displayName") if isinstance(body, dict) else None)
            if name is None:
                return _common.error_response(
                    "VALIDATION_ERROR", "un nom de 2 à 60 caractères, avec au moins une lettre", 400
                )
            user._babana_set_client_name(name)
            return _common.json_response(_build_user_payload(user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/name")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    # POST /me/language (I18N-EN, 20 décembre) : client comme chauffeur choisit sa langue.
    @http.route("/api/v1/me/language", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def set_my_language(self, **_kwargs):
        try:
            _env, user = _common.authenticated_user()
            body = _common.parse_json_body()
            language = body.get("language") if isinstance(body, dict) else None
            if language not in i18n.LANGUAGES:
                return _common.error_response("VALIDATION_ERROR", "language doit valoir 'fr' ou 'en'", 400)
            user.partner_id.sudo().babana_language = language
            return _common.json_response(_build_user_payload(user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/language")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    # POST /me/photo (13 décembre) : le client change sa photo de profil -- elle vaut tout de suite.
    # Un chauffeur la dépose comme une pièce (POST /driver/documents) : le client la voit pendant
    # la course, l'agence la valide d'abord. Mêmes contrôles du fichier que les pièces (L1-05).
    @http.route("/api/v1/me/photo", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def set_my_photo(self, **_kwargs):
        try:
            env, user = _common.authenticated_user()
            if user._babana_role() == "driver":
                return _common.error_response(
                    "PHOTO_NOT_EDITABLE", "la photo d'un chauffeur se dépose comme une pièce, validée par l'agence", 403
                )
            uploaded = request.httprequest.files.get("file")
            if uploaded is None or not uploaded.filename:
                return _common.error_response("VALIDATION_ERROR", "file manquant", 400)
            data = uploaded.read()
            if len(data) > storage.default_max_upload_bytes(env):
                return _common.error_response("VALIDATION_ERROR", "fichier trop volumineux", 400)
            real_mime_type = storage.sniff_mime_type(data)
            if real_mime_type is None or real_mime_type != request.httprequest.form.get("contentType"):
                return _common.error_response(
                    "DOCUMENT_TYPE_MISMATCH", "le type MIME réel du fichier ne correspond pas au type déclaré", 400
                )
            if real_mime_type not in PROFILE_PHOTO_MIME_TYPES:
                return _common.error_response("VALIDATION_ERROR", "la photo doit être une image JPEG ou PNG", 400)
            user.partner_id._babana_set_photo(data, real_mime_type, uploaded.filename)
            return _common.json_response(_build_user_payload(user), 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/photo")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)


    # POST /me/delete-account (ACCOUNT-DELETION, 20 décembre) -- exigée par Google Play pour tout
    # compte créé dans l'app. Client : anonymisé et archivé tout de suite (res_users_deletion.py),
    # sa session ne vaut plus rien. Chauffeur : une demande, que l'agence traite (une moto, un
    # solde peuvent encore lui être rattachés). Une course en cours refuse, dans les deux cas.
    @http.route("/api/v1/me/delete-account", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def delete_my_account(self, **_kwargs):
        try:
            _env, user = _common.authenticated_user()
            if user._babana_active_ride_count():
                return _common.error_response(
                    "ACCOUNT_HAS_ACTIVE_RIDE", "terminer ou annuler la course en cours d'abord", 409
                )
            if user._babana_role() == "driver":
                requested_at = user._babana_driver()._babana_request_deletion()
                return _common.json_response({"status": "requested", "requestedAt": _iso(requested_at)}, 200)
            user._babana_delete_account()
            return _common.json_response({"status": "deleted", "requestedAt": None}, 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except AccountHasActiveRide:
            return _common.error_response(
                "ACCOUNT_HAS_ACTIVE_RIDE", "terminer ou annuler la course en cours d'abord", 409
            )
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/me/delete-account")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)


def _parse_json_body():
    try:
        body = json.loads(request.httprequest.get_data(as_text=True) or "{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def _issue_access_token(user) -> tuple[str, int]:
    # Claims alignées sur AccessTokenClaimsSchema (packages/contracts/src/auth/access-token.ts,
    # D23) : "sub", pas "uid" -- le claim RFC 7519 enregistré pour le sujet, celui que le
    # service temps réel vérifie sans jamais appeler Odoo (ws/token.ts). "jti" est un UUID, pas
    # un hex brut : le schéma partagé l'exige (z.string().uuid()).
    jwt_secret = os.environ["JWT_SECRET"]
    now = int(time.time())
    role = user._babana_role()
    claims = {
        "sub": user.babana_public_id,
        "role": role,
        "iat": now,
        "exp": now + ACCESS_TOKEN_TTL_SECONDS,
        "jti": str(uuid.uuid4()),
    }
    if role == "driver":
        # babana.driver.public_id, DISTINCT de "sub" (res.users.babana_public_id) -- confondre
        # les deux affecterait une connexion au mauvais chauffeur (D23). babana.driver existe
        # toujours ici : L1-03R crée la fiche dès le premier sign-in chauffeur.
        driver = user._babana_driver()
        claims["driverId"] = driver.public_id
        # Un appareil par chauffeur (15 novembre) : la session courante, que chaque requête
        # compare (controllers/_common.py) -- absente tant qu'aucune connexion ne l'a ouverte.
        if driver.sudo().active_session_id:
            claims["sid"] = driver.sudo().active_session_id
    return jwt.encode(claims, jwt_secret, algorithm="HS256"), ACCESS_TOKEN_TTL_SECONDS


def _build_user_payload(user, *, picture=None) -> dict:
    # Même objet que AuthenticatedUserSchema (packages/contracts/src/http/auth.ts, D35) --
    # une seule définition côté fil, et désormais un seul point de construction côté serveur :
    # _build_session (ci-dessous) et GET /me (plus haut) appellent tous deux cette fonction,
    # aucun des deux ne recompose le payload à la main.
    role = user._babana_role()
    payload = {
        "id": user.babana_public_id,
        "role": role,
        "displayName": user.name,
        # 13 décembre : la photo du compte (validée pour un chauffeur, donnée pour un client) ; à
        # défaut, celle du compte Google, connue à la seule connexion Google.
        "photoUrl": user._babana_photo_url() or picture,
        # Une seule vérité pour les deux rôles : le partenaire du compte (L1-09).
        "phoneVerified": user.partner_id.babana_phone_verified,
        # 11 décembre : l'app ne montre que « Votre nom » tant que c'est vrai (POST /me/name).
        "nameRequired": user._babana_name_required(),
        # I18N-EN : la langue de ses écrans, de ses notifications et de ses SMS.
        "language": i18n.language_of_user(user),
    }
    # Note reçue, dans les deux sens (2 novembre) : le chauffeur par ses clients (L4-09), le
    # client par ses chauffeurs -- « nouveau » (`average: None`) sous babana.rating_min_count.
    ratings = user.env["babana.client.rating"]
    if role != "driver":
        partner = user.partner_id.sudo()
        payload["rating"] = ratings._summary(partner.babana_client_rating_avg, partner.babana_client_rating_count)
    else:
        # babana.driver (L1-03) est désormais créé dès le premier sign-in chauffeur (L1-03R) :
        # la recherche trouve toujours une fiche.
        driver = user._babana_driver()
        payload["rating"] = ratings._summary(driver.rating_avg, driver.rating_count)
        payload["driverStatus"] = driver.state
        # Motif présent seulement pour une décision négative sur le dossier entier
        # (amoa/questions/REPONSES-2026-09-04.md §2) -- `null` explicite le reste du temps, jamais
        # omis : même règle que le motif d'un document rejeté (controllers/documents.py, D30).
        if driver.state in ("rejected", "suspended"):
            payload["driverRejectionReason"] = driver.rejection_reason or None
        else:
            payload["driverRejectionReason"] = None
        payload["driverPriority"] = _priority_payload(driver)
        # Suppression demandée (20 décembre) : l'app le dit au lieu de reproposer la demande.
        payload["deletionRequestedAt"] = _iso(driver.deletion_requested_at)
    return payload


def _iso(value):
    return value.replace(microsecond=0).isoformat() + "Z" if value else None


def _priority_payload(driver) -> dict:
    # Priorité à l'affectation (19 novembre) : chaque valeur ET chaque maximum viennent du serveur,
    # l'app n'affiche que ce qu'on lui envoie (invariant 3) -- aucun seuil ni barème côté app.
    entry = priority.compute(driver.sudo())[driver.id]
    return {
        "total": entry.total,
        "max": entry.max_total,
        "ridePoints": entry.ride_points,
        "ridePointsMax": entry.ride_points_max,
        "newDriverPoints": entry.new_driver_points,
        "newDriverPointsMax": entry.new_driver_points_max,
        "newDriverUntil": _common.iso_datetime(entry.new_driver_until) if entry.new_driver_points else None,
        "starPoints": entry.star_points,
        "starPointsMax": entry.star_points_max,
    }


def _build_session(user, refresh_token: str, *, picture=None) -> dict:
    access_token, expires_in = _issue_access_token(user)
    return {
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "expiresIn": expires_in,
        "user": _build_user_payload(user, picture=picture),
    }
