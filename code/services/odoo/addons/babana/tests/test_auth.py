# Tests du contrôleur d'authentification Google (L1-01). Contre mock-google-identity (L0-08) :
# c'est ce service simulé qui rend les tests négatifs écrivables — impossible contre le vrai
# Google (D19).
from __future__ import annotations

import json
import os
from datetime import timedelta

import requests

from odoo.tests.common import HttpCase, tagged
from odoo.tests.common import _super_send

from ..controllers.auth import _issue_access_token
from ..services.access_token import verify_access_token


def _mock_google_base_url() -> str:
    return os.environ.get("GOOGLE_MOCK_IDENTITY_URL", "http://mock-google-identity:4000")


def _first_allowed_audience() -> str:
    raw = os.environ.get("GOOGLE_OAUTH_CLIENT_IDS", "")
    first = raw.split(",")[0].strip()
    assert first, "GOOGLE_OAUTH_CLIENT_IDS doit être configurée pour exécuter ces tests"
    return first


def _mint_google_token(**overrides) -> str:
    payload = dict(overrides)
    # Un champ explicite du corps l'emporte toujours sur la variante "invalid" côté mock (voir
    # services/mocks/google-identity) : ne pas fixer `aud` ici quand le test veut précisément un
    # `aud` hors liste blanche, sinon la valeur par défaut écraserait la variante testée.
    if "aud" not in payload and payload.get("invalid") != "aud":
        payload["aud"] = _first_allowed_audience()
    response = requests.post(f"{_mock_google_base_url()}/token", json=payload, timeout=5)
    response.raise_for_status()
    return response.json()["id_token"]


@tagged("post_install", "-at_install")
class TestGoogleAuth(HttpCase):
    @classmethod
    def _request_handler(cls, s, r, **kw):
        # Le garde-fou du framework de test Odoo bloque toute requête HTTP externe non prévue
        # (BlockedRequest) sauf vers HOST/localhost. mock-google-identity (L0-08) est un
        # conteneur distinct, délibérément joignable pour rendre ces tests écrivables (D19) —
        # ce n'est pas un vrai service externe, c'est l'émetteur de test. Le laisser passer,
        # tout le reste retombe sur le comportement par défaut (bloqué).
        if r.url.startswith(_mock_google_base_url()):
            return _super_send(s, r, **kw)
        return super()._request_handler(s, r, **kw)

    def _post_auth(self, id_token, role="client"):
        return self.url_open(
            "/api/v1/auth/google",
            data=json.dumps({"idToken": id_token, "role": role}).encode(),
            headers={"Content-Type": "application/json"},
        )

    # --- Critère 1 : crée au premier appel, reprend au second --------------------------------

    def test_valid_token_creates_user_on_first_call(self):
        sub = "sub-first-call-test"
        token = _mint_google_token(sub=sub, email="amina@example.invalid")

        response = self._post_auth(token, role="client")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["accessToken"])
        self.assertTrue(body["refreshToken"])
        self.assertEqual(body["expiresIn"], 3600)
        self.assertEqual(body["user"]["role"], "client")
        self.assertNotIn("driverStatus", body["user"])

        users = self.env["res.users"].sudo().search([("google_sub", "=", sub)])
        self.assertEqual(len(users), 1)

    def test_valid_token_reuses_user_on_second_call(self):
        sub = "sub-second-call-test"
        self._post_auth(_mint_google_token(sub=sub, email="a@example.invalid"), role="client")
        count_after_first = (
            self.env["res.users"].sudo().search_count([("google_sub", "=", sub)])
        )

        self._post_auth(_mint_google_token(sub=sub, email="a@example.invalid"), role="client")
        count_after_second = (
            self.env["res.users"].sudo().search_count([("google_sub", "=", sub)])
        )

        self.assertEqual(count_after_first, 1)
        self.assertEqual(count_after_second, 1)

    # --- Critères 2 à 5 : chaque vérification rejette isolément -------------------------------

    def test_invalid_signature_rejected(self):
        token = _mint_google_token(sub="sub-bad-sig", invalid="signature")
        response = self._post_auth(token)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "INVALID_GOOGLE_TOKEN")

    def test_invalid_audience_rejected(self):
        # Critère d'acceptation 3 : « la vulnérabilité classique de cette intégration » --
        # test explicite obligatoire, pas seulement souhaitable.
        token = _mint_google_token(sub="sub-bad-aud", invalid="aud")
        response = self._post_auth(token)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "INVALID_GOOGLE_TOKEN")

    def test_expired_token_rejected(self):
        token = _mint_google_token(sub="sub-expired", invalid="exp")
        response = self._post_auth(token)
        self.assertEqual(response.status_code, 401)

    def test_email_not_verified_rejected(self):
        token = _mint_google_token(sub="sub-unverified", invalid="email_verified")
        response = self._post_auth(token)
        self.assertEqual(response.status_code, 401)

    def test_unexpected_issuer_rejected(self):
        token = _mint_google_token(sub="sub-bad-iss", invalid="iss")
        response = self._post_auth(token)
        self.assertEqual(response.status_code, 401)

    # --- Critère 6 : retrouvé par sub, jamais dupliqué sur changement d'email -----------------

    def test_email_change_does_not_create_duplicate(self):
        sub = "sub-email-change"
        self._post_auth(_mint_google_token(sub=sub, email="old@example.invalid"), role="client")
        self._post_auth(_mint_google_token(sub=sub, email="new@example.invalid"), role="client")

        users = self.env["res.users"].sudo().search([("google_sub", "=", sub)])
        self.assertEqual(len(users), 1)

    # --- Critère 8 : chauffeur non approuvé obtient un jeton et un statut pending -------------

    def test_pending_driver_gets_token_with_pending_status(self):
        sub = "sub-driver-pending"
        token = _mint_google_token(sub=sub, email="driver@example.invalid")

        response = self._post_auth(token, role="driver")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["user"]["role"], "driver")
        self.assertEqual(body["user"]["driverStatus"], "pending")

    def test_client_account_is_refused_as_driver(self):
        # 18 décembre, même règle que la connexion par téléphone (test_otp_login.py) : un compte
        # client ne reçoit jamais de session chauffeur sans candidature.
        sub = "sub-client-then-driver"
        self._post_auth(_mint_google_token(sub=sub, email="c@example.invalid"), role="client")

        response = self._post_auth(_mint_google_token(sub=sub, email="c@example.invalid"), role="driver")

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "ACCOUNT_IS_CLIENT")
        self.assertFalse(
            self.env["babana.driver"].sudo().search([("user_id.google_sub", "=", sub)])
        )

    # --- Critère 9 : aucun hr.employee n'est créé par l'authentification (L1-03R2) ------------

    def test_driver_signup_creates_no_hr_employee(self):
        # Correction du 13 août (amoa/questions/REPONSES-2026-08-13.md) : un sign-in chauffeur
        # crée une candidature (babana.driver, state='pending'), jamais une fiche employé --
        # c'est désormais L1-06 (hors de ce lot) qui écrit dans hr, à l'approbation seulement.
        employee_count_before = self.env["hr.employee"].sudo().search_count([])

        token = _mint_google_token(sub="sub-no-employee", email="candidate@example.invalid")
        response = self._post_auth(token, role="driver")

        self.assertEqual(response.status_code, 200)
        employee_count_after = self.env["hr.employee"].sudo().search_count([])
        self.assertEqual(employee_count_before, employee_count_after)

        driver = self.env["babana.driver"].sudo().search(
            [("user_id.google_sub", "=", "sub-no-employee")]
        )
        self.assertEqual(driver.state, "pending")
        self.assertFalse(driver.employee_id)

    # --- Critère 10 : la création de candidature est soumise à une limitation de débit -------

    def test_driver_candidacy_creation_is_rate_limited(self):
        # Toutes les requêtes de ce test client partagent la même adresse IP source -- le
        # vecteur concret que la limitation vise (amoa/questions/REPONSES-2026-08-13.md :
        # « n'importe quel compte Google ... » depuis la même origine).
        self.env["ir.config_parameter"].sudo().set_param(
            "babana.driver_candidacy_rate_limit_max", "2"
        )

        for i in range(2):
            token = _mint_google_token(
                sub=f"sub-rate-limit-{i}", email=f"rl{i}@example.invalid"
            )
            response = self._post_auth(token, role="driver")
            self.assertEqual(response.status_code, 200)

        over_limit_token = _mint_google_token(
            sub="sub-rate-limit-over", email="over@example.invalid"
        )
        blocked = self._post_auth(over_limit_token, role="driver")
        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(blocked.json()["error"]["code"], "RATE_LIMITED")

        # Toujours aucun hr.employee, y compris pour les candidatures bloquées par le débit.
        self.assertFalse(
            self.env["res.users"].sudo().search([("google_sub", "=", "sub-rate-limit-over")])
        )

    # --- Requête malformée : rejetée avant toute vérification de jeton ------------------------

    def test_missing_role_rejected_before_token_verification(self):
        response = self.url_open(
            "/api/v1/auth/google",
            data=json.dumps({"idToken": "irrelevant"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")

    # --- D45 (amoa/questions/REPONSES-2026-08-29.md §1) : le fuseau se pose à la création,
    # paramétrable -- sans lui, tout compte hérite du défaut Odoo (Europe/Brussels) et sa
    # "recette du jour" (babana_driver.py::_babana_activity) se décale de plusieurs
    # heures par jour à Douala. ---------------------------------------------------------------

    def test_new_account_gets_the_configured_default_timezone(self):
        sub = "sub-tz-default-test"
        self._post_auth(_mint_google_token(sub=sub, email="tz@example.invalid"), role="client")

        user = self.env["res.users"].sudo().search([("google_sub", "=", sub)])
        self.assertEqual(user.tz, "Africa/Douala")

    def test_default_timezone_is_configurable_without_touching_code(self):
        self.env["ir.config_parameter"].sudo().set_param(
            "babana.default_account_tz", "Europe/Paris"
        )
        sub = "sub-tz-configured-test"
        self._post_auth(_mint_google_token(sub=sub, email="tz2@example.invalid"), role="client")

        user = self.env["res.users"].sudo().search([("google_sub", "=", sub)])
        self.assertEqual(user.tz, "Europe/Paris")


@tagged("post_install", "-at_install")
class TestAuthRefreshAndLogout(HttpCase):
    @classmethod
    def _request_handler(cls, s, r, **kw):
        if r.url.startswith(_mock_google_base_url()):
            return _super_send(s, r, **kw)
        return super()._request_handler(s, r, **kw)

    def _login(self, sub):
        token = _mint_google_token(sub=sub, email=f"{sub}@example.invalid")
        response = self.url_open(
            "/api/v1/auth/google",
            data=json.dumps({"idToken": token, "role": "client"}).encode(),
            headers={"Content-Type": "application/json"},
        )
        return response.json()

    def _post(self, path, payload):
        return self.url_open(
            path, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}
        )

    def test_refresh_rotates_and_old_refresh_token_becomes_unusable(self):
        # Ce test vérifie le comportement AU-DELÀ de la fenêtre de grâce (D36) -- le cas "vol",
        # pas le cas "réessai réseau" -- voir
        # test_replaying_a_just_rotated_token_within_the_grace_window_replays_the_same_pair
        # ci-dessous pour le cas inverse. On vieillit directement l'horodatage de rotation plutôt
        # que de mettre la fenêtre à zéro : deux appels HTTP consécutifs sur le même worker de
        # test peuvent tomber dans la même seconde d'horloge -- fields.Datetime.now() est tronqué
        # à la seconde (précision de stockage), une fenêtre à zéro ne serait alors pas fiable.
        session = self._login("sub-refresh-flow")
        first_refresh = session["refreshToken"]

        response = self._post("/api/v1/auth/refresh", {"refreshToken": first_refresh})
        self.assertEqual(response.status_code, 200)
        new_session = response.json()
        self.assertNotEqual(new_session["refreshToken"], first_refresh)
        self.assertTrue(new_session["accessToken"])

        rotated_record = self.env["babana.token"].sudo().search(
            [("token_hash", "=", self.env["babana.token"]._hash(first_refresh))]
        )
        rotated_record.write({"rotated_at": rotated_record.rotated_at - timedelta(hours=1)})
        rotated_record.flush_recordset(["rotated_at"])

        # Critère 3 : réutiliser l'ancien jeton (déjà consommé), hors fenêtre de grâce, révoque
        # toute la famille.
        replay = self._post("/api/v1/auth/refresh", {"refreshToken": first_refresh})
        self.assertEqual(replay.status_code, 401)
        self.assertEqual(replay.json()["error"]["code"], "TOKEN_REVOKED")

        # La famille entière est révoquée : le second jeton, pourtant jamais rejoué, ne
        # fonctionne plus non plus.
        second_attempt = self._post(
            "/api/v1/auth/refresh", {"refreshToken": new_session["refreshToken"]}
        )
        self.assertEqual(second_attempt.status_code, 401)
        self.assertEqual(second_attempt.json()["error"]["code"], "TOKEN_REVOKED")

    def test_replaying_a_just_rotated_token_within_the_grace_window_replays_the_same_pair(self):
        # Critère 3 bis (D36), bout en bout : une coupure réseau juste après l'envoi du jeton --
        # le téléphone retente avec le même jeton, déjà consommé côté serveur. Dans la fenêtre de
        # grâce, il doit récupérer exactement le couple déjà émis, pas une erreur.
        self.env["ir.config_parameter"].sudo().set_param(
            "babana.token_reuse_grace_seconds", "60"
        )
        session = self._login("sub-refresh-grace-flow")
        first_refresh = session["refreshToken"]

        first_response = self._post("/api/v1/auth/refresh", {"refreshToken": first_refresh})
        self.assertEqual(first_response.status_code, 200)
        first_result = first_response.json()

        replay = self._post("/api/v1/auth/refresh", {"refreshToken": first_refresh})
        self.assertEqual(replay.status_code, 200)
        replayed_result = replay.json()
        self.assertEqual(replayed_result["refreshToken"], first_result["refreshToken"])

        # Le jeton rejoué reste utilisable pour une rotation normale ensuite -- rien n'a été
        # révoqué par le rejeu.
        next_rotation = self._post(
            "/api/v1/auth/refresh", {"refreshToken": replayed_result["refreshToken"]}
        )
        self.assertEqual(next_rotation.status_code, 200)

    def test_refresh_with_unknown_token_is_unauthorized(self):
        response = self._post("/api/v1/auth/refresh", {"refreshToken": "jamais-emis"})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "UNAUTHORIZED")

    def test_logout_revokes_the_token(self):
        session = self._login("sub-logout-flow")

        logout_response = self._post(
            "/api/v1/auth/logout", {"refreshToken": session["refreshToken"]}
        )
        self.assertEqual(logout_response.status_code, 200)
        self.assertEqual(logout_response.json(), {"revoked": True})

        replay = self._post("/api/v1/auth/refresh", {"refreshToken": session["refreshToken"]})
        self.assertEqual(replay.status_code, 401)
        self.assertEqual(replay.json()["error"]["code"], "TOKEN_REVOKED")

    def test_refresh_missing_body_field_is_validation_error(self):
        response = self._post("/api/v1/auth/refresh", {})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")


@tagged("post_install", "-at_install")
class TestOneDevicePerDriver(HttpCase):
    """15 novembre : un compte chauffeur n'est connecté que sur un téléphone à la fois. La
    nouvelle connexion gagne ; l'ancien téléphone est refusé, même avec un jeton pas encore
    expiré. Le client garde autant d'appareils qu'il veut."""

    @classmethod
    def _request_handler(cls, s, r, **kw):
        if r.url.startswith(_mock_google_base_url()):
            return _super_send(s, r, **kw)
        return super()._request_handler(s, r, **kw)

    def _login(self, sub, role):
        token = _mint_google_token(sub=sub, email=f"{sub}@example.invalid")
        return self.url_open(
            "/api/v1/auth/google",
            data=json.dumps({"idToken": token, "role": role}).encode(),
            headers={"Content-Type": "application/json"},
        ).json()

    def _me(self, session):
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {session['accessToken']}"})

    def _refresh(self, session):
        return self.url_open(
            "/api/v1/auth/refresh",
            data=json.dumps({"refreshToken": session["refreshToken"]}).encode(),
            headers={"Content-Type": "application/json"},
        )

    def test_a_second_phone_signs_the_first_one_out(self):
        first_phone = self._login("sub-one-device", "driver")
        self.assertEqual(self._me(first_phone).status_code, 200)

        second_phone = self._login("sub-one-device", "driver")

        refused = self._me(first_phone)
        self.assertEqual(refused.status_code, 401)
        self.assertEqual(refused.json()["error"]["code"], "SESSION_REPLACED")
        # Son renouvellement non plus : la famille est révoquée.
        self.assertEqual(self._refresh(first_phone).json()["error"]["code"], "TOKEN_REVOKED")
        # Le nouveau téléphone, lui, fonctionne -- et son renouvellement garde la session.
        self.assertEqual(self._me(second_phone).status_code, 200)
        renewed = self._refresh(second_phone).json()
        self.assertEqual(self._me(renewed).status_code, 200)

    def test_the_access_token_carries_the_current_session(self):
        session = self._login("sub-one-device-sid", "driver")
        claims = verify_access_token(session["accessToken"])
        user = self.env["res.users"].sudo().search([("babana_public_id", "=", claims["sub"])])
        self.assertEqual(claims["sid"], user._babana_driver().sudo().active_session_id)

    def test_a_client_keeps_several_phones(self):
        first_phone = self._login("sub-client-two-phones", "client")
        second_phone = self._login("sub-client-two-phones", "client")
        self.assertEqual(self._me(first_phone).status_code, 200)
        self.assertEqual(self._me(second_phone).status_code, 200)
        self.assertNotIn("sid", verify_access_token(first_phone["accessToken"]))

    def test_a_driver_token_from_before_the_change_stays_valid_until_the_next_sign_in(self):
        session = self._login("sub-one-device-legacy", "driver")
        claims = verify_access_token(session["accessToken"])
        driver = self.env["res.users"].sudo().search([("babana_public_id", "=", claims["sub"])])._babana_driver()
        driver.sudo().write({"active_session_id": False})
        legacy = _issue_access_token(driver.user_id)[0]
        self.assertNotIn("sid", verify_access_token(legacy))
        self.assertEqual(self._me({"accessToken": legacy}).status_code, 200)
