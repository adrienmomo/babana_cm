# Aide et assistance (HELP, 20 décembre) : contacts de l'agence et questions fréquentes de l'appelant.
from __future__ import annotations

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestSupport(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _get(self, user):
        return self.url_open("/api/v1/support", headers={"Authorization": f"Bearer {self._token(user)}"})

    def _user(self, phone, role):
        return self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role=role)

    def setUp(self):
        super().setUp()
        Param = self.env["ir.config_parameter"].sudo()
        for key in ("babana.support_phone", "babana.support_whatsapp", "babana.support_hours"):
            Param.set_param(key, False)
        self.env["babana.faq"].sudo().search([]).write({"active": False})
        Faq = self.env["babana.faq"].sudo()
        Faq.create({"question": "Q passager", "answer": "R", "audience": "client", "sequence": 2})
        Faq.create({"question": "Q chauffeur", "answer": "R", "audience": "driver", "sequence": 1})
        Faq.create({"question": "Q tous", "answer": "R", "audience": "all", "sequence": 3})
        Faq.create({"question": "Q archivée", "answer": "R", "audience": "all", "sequence": 0, "active": False})

    def test_each_role_reads_its_questions_in_order_never_archived_ones(self):
        client = self._get(self._user("+237690005101", "client")).json()
        driver = self._get(self._user("+237690005102", "driver")).json()
        self.assertEqual([q["question"] for q in client["faq"]], ["Q passager", "Q tous"])
        self.assertEqual([q["question"] for q in driver["faq"]], ["Q chauffeur", "Q tous"])

    def test_contacts_come_from_the_settings_and_an_empty_one_is_null(self):
        Param = self.env["ir.config_parameter"].sudo()
        Param.set_param("babana.support_phone", " +237690000000 ")
        Param.set_param("babana.support_hours", "Tous les jours, 6 h – 22 h")
        contact = self._get(self._user("+237690005103", "client")).json()["contact"]
        self.assertEqual(contact, {"phone": "+237690000000", "whatsapp": None, "hours": "Tous les jours, 6 h – 22 h"})

    def test_without_a_token_nothing_is_read(self):
        self.assertEqual(self.url_open("/api/v1/support").status_code, 401)

    def test_the_default_questions_are_installed(self):
        self.assertTrue(self.env.ref("babana.faq_client_order"))
        self.assertTrue(self.env.ref("babana.faq_driver_online"))
