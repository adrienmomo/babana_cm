# Langue de l'utilisateur (I18N-EN, 20 décembre) : gardée sur son profil, elle décide de la langue
# des textes que le serveur compose pour lui -- SMS du code, notifications push, motifs qui
# empêchent un chauffeur de passer en ligne. Le français reste la langue par défaut.
from __future__ import annotations

import ast
import json
import re
import uuid
from pathlib import Path
from unittest.mock import patch

from odoo.tests.common import HttpCase, TransactionCase, tagged

from ..controllers.auth import _issue_access_token
from ..controllers.ride_chat import QUICK_LABELS
from ..services import i18n, push, sms

MODULE_ROOT = Path(__file__).resolve().parent.parent
# Fonctions dont les arguments littéraux sont des textes sources : `tr(langue, texte)`, et les deux
# envois de notification de course, qui traduisent leur titre et leur corps.
_SOURCE_ARGUMENTS = {"tr": slice(1, 2), "_babana_push_client": slice(0, 2), "_babana_push_driver": slice(0, 2)}


def _source_texts():
    """Chaque texte passé sous forme littérale à une fonction de `_SOURCE_ARGUMENTS`."""
    texts = {}
    for path in MODULE_ROOT.rglob("*.py"):
        if "tests" in path.parts or "migrations" in path.parts:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            name = getattr(node.func, "attr", None) or getattr(node.func, "id", None)
            if name not in _SOURCE_ARGUMENTS:
                continue
            for argument in node.args[_SOURCE_ARGUMENTS[name]]:
                if isinstance(argument, ast.Constant) and isinstance(argument.value, str):
                    texts[argument.value] = path.name
    return texts


@tagged("post_install", "-at_install")
class TestI18nCatalog(TransactionCase):
    def test_every_source_text_has_its_english_translation(self):
        texts = _source_texts()
        self.assertGreater(len(texts), 20, "le relevé ne trouve plus les textes")
        missing = sorted(f"{file} : {text}" for text, file in texts.items() if text not in i18n.EN)
        self.assertEqual(missing, [])

    def test_quick_messages_are_translated_too(self):
        self.assertEqual(sorted(label for label in QUICK_LABELS.values() if label not in i18n.EN), [])

    def test_no_translation_is_left_unused(self):
        used = set(_source_texts()) | set(QUICK_LABELS.values()) | {"Client", "Chauffeur"}
        self.assertEqual(sorted(set(i18n.EN) - used), [])

    def test_placeholders_match_on_both_sides(self):
        names = lambda text: sorted(re.findall(r"\{(\w+)\}", text))  # noqa: E731
        self.assertEqual([source for source, english in i18n.EN.items() if names(source) != names(english)], [])

    def test_french_is_the_default_and_unknown_languages_fall_back_to_it(self):
        self.assertEqual(i18n.tr("en", "Course terminée"), "Ride completed")
        for language in ("fr", None, False, "de", ""):
            self.assertEqual(i18n.tr(language, "Course terminée"), "Course terminée", language)
        self.assertEqual(i18n.tr("en", "Texte sans traduction"), "Texte sans traduction")

    def test_a_new_account_speaks_french(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690004401", role="client")
        self.assertEqual(user.partner_id.babana_language, "fr")


@tagged("post_install", "-at_install")
class TestUserLanguage(HttpCase):
    def setUp(self):
        super().setUp()
        sms.reset_sms_provider_cache()
        sms.drain_sent()
        self.addCleanup(sms.reset_sms_provider_cache)
        self.env["ir.config_parameter"].sudo().set_param("babana.otp_requests_per_ip_hour", "1000")

    def _post(self, path, body, token=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return self.url_open(path, data=json.dumps(body).encode(), headers=headers)

    def _me(self, token):
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).json()

    def _client(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")
        return user, _issue_access_token(user)[0]

    # --- POST /me/language ------------------------------------------------------------------

    def test_the_profile_carries_the_language_and_the_user_changes_it(self):
        user, token = self._client("+237690004411")
        self.assertEqual(self._me(token)["language"], "fr")

        response = self._post("/api/v1/me/language", {"language": "en"}, token)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["language"], "en")
        self.assertEqual(user.partner_id.babana_language, "en")
        self.assertEqual(self._me(token)["language"], "en")

    def test_a_driver_chooses_his_language_too(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690004412", role="driver")
        token = _issue_access_token(user)[0]
        response = self._post("/api/v1/me/language", {"language": "en"}, token)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["language"], "en")

    def test_an_unknown_language_is_refused_and_nothing_changes(self):
        user, token = self._client("+237690004413")
        for language in ("de", "EN", "", None):
            response = self._post("/api/v1/me/language", {"language": language}, token)
            self.assertEqual(response.status_code, 400, language)
            self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(user.partner_id.babana_language, "fr")

    def test_requires_authentication(self):
        response = self._post("/api/v1/me/language", {"language": "en"})
        self.assertEqual(response.status_code, 401)

    # --- Le code SMS --------------------------------------------------------------------------

    def _request_code(self, phone, language=None):
        body = {"phoneNumber": phone, "role": "client"}
        if language is not None:
            body["language"] = language
        return self._post("/api/v1/auth/otp/request", body)

    def _verify_last(self, verification_id):
        code = re.search(r"\b(\d{6})\b", sms.recent_sent()[-1]["message"]).group(1)
        return self._post("/api/v1/auth/otp/verify", {"verificationId": verification_id, "code": code})

    def test_the_sms_and_a_new_account_follow_the_language_of_the_phone(self):
        response = self._request_code("+237690004421", "en")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(sms.recent_sent()[-1]["message"].startswith("Babana: your code is "))

        session = self._verify_last(response.json()["verificationId"]).json()

        self.assertEqual(session["user"]["language"], "en")

    def test_without_a_language_the_sms_is_in_french(self):
        response = self._request_code("+237690004422")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(sms.recent_sent()[-1]["message"].startswith("Babana : votre code est "))
        session = self._verify_last(response.json()["verificationId"]).json()
        self.assertEqual(session["user"]["language"], "fr")

    def test_an_existing_account_keeps_its_language(self):
        user, _token = self._client("+237690004423")
        user.partner_id.babana_language = "en"
        response = self._request_code("+237690004423", "fr")
        session = self._verify_last(response.json()["verificationId"]).json()
        self.assertEqual(session["user"]["language"], "en")

    def test_an_unknown_language_is_refused_before_any_sms(self):
        response = self._request_code("+237690004424", "es")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(sms.recent_sent(), [])

    # --- Les motifs d'un chauffeur ------------------------------------------------------------

    def test_an_english_driver_reads_why_he_cannot_go_online_in_english(self):
        sub = f"sub-i18n-{uuid.uuid4().hex[:8]}"
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Driver English", role="driver"
        )
        user.partner_id.babana_language = "en"
        token = _issue_access_token(user)[0]

        body = self.url_open("/api/v1/drivers/me/availability", headers={"Authorization": f"Bearer {token}"}).json()

        messages = {blocker["code"]: blocker["message"] for blocker in body["blockers"]}
        self.assertEqual(messages["DRIVER_NOT_APPROVED"], "Your application is not approved.")
        self.assertEqual(messages["SELFIE_REQUIRED"], "Take a selfie wearing your helmet to go online.")


@tagged("post_install", "-at_install")
class TestPushLanguage(TransactionCase):
    def test_the_client_is_notified_in_his_language(self):
        client_user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=f"sub-i18n-push-{uuid.uuid4().hex[:6]}", email="i18n@example.invalid", name="Client English", role="client"
        )
        client_user.partner_id.babana_language = "en"
        employee = self.env["hr.employee"].create({"name": "Chauffeur Langue"})
        driver = self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})
        ride = self.env["babana.ride"].sudo().action_request(
            {"client_id": client_user.partner_id.id, "pickup_latitude": 4.05, "pickup_longitude": 9.7,
             "dropoff_latitude": 4.06, "dropoff_longitude": 9.71, "reference_distance_km": 2}
        )
        ride.action_propose(by_partner=client_user.partner_id, driver=driver)

        with patch.object(push, "notify_users_async") as notify:
            ride.action_accept(by_driver=driver)
            ride.action_mark_arrived(by_driver=driver)

        titles = [call.args[2].title for call in notify.call_args_list]
        self.assertEqual(titles, ["A driver is on the way", "Your driver has arrived"])

    def test_a_french_client_is_notified_in_french(self):
        client_user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=f"sub-i18n-push-fr-{uuid.uuid4().hex[:6]}", email="i18n-fr@example.invalid", name="Client Fr", role="client"
        )
        employee = self.env["hr.employee"].create({"name": "Chauffeur Langue Fr"})
        driver = self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})
        ride = self.env["babana.ride"].sudo().action_request(
            {"client_id": client_user.partner_id.id, "pickup_latitude": 4.05, "pickup_longitude": 9.7,
             "dropoff_latitude": 4.06, "dropoff_longitude": 9.71, "reference_distance_km": 2}
        )
        ride.action_propose(by_partner=client_user.partner_id, driver=driver)
        with patch.object(push, "notify_users_async") as notify:
            ride.action_accept(by_driver=driver)
        self.assertEqual(notify.call_args.args[2].title, "Un chauffeur arrive")
