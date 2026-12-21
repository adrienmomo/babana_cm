# « Se former » (TRAINING, 21 décembre) : les fiches dans la langue du chauffeur, « J'ai compris »,
# et le texte anglais facultatif des questions fréquentes (I18N-EN).
from __future__ import annotations

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestTraining(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _headers(self, user):
        return {"Authorization": f"Bearer {self._token(user)}"}

    def _list(self, user):
        return self.url_open("/api/v1/drivers/me/training", headers=self._headers(user))

    def _read(self, user, card_id):
        return self.url_open(f"/api/v1/drivers/me/training/{card_id}/read", data=b"{}", headers={**self._headers(user), "Content-Type": "application/json"})

    def _user(self, phone, role, language="fr"):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role=role)
        user.partner_id.babana_language = language
        return user

    def setUp(self):
        super().setUp()
        Card = self.env["babana.training.card"].sudo()
        Card.search([]).write({"active": False})
        self.second = Card.create({"title": "Encaisser", "body": "Recevez", "sequence": 2})
        self.first = Card.create(
            {"title": "Casque", "body": "Tendez-le", "title_en": "Helmet", "body_en": "Hand it over", "sequence": 1}
        )
        self.archived = Card.create({"title": "Ancienne", "body": "R", "sequence": 0, "active": False})

    def test_a_driver_reads_the_cards_in_order_never_archived_ones(self):
        cards = self._list(self._user("+237690008101", "driver")).json()["cards"]
        self.assertEqual(
            cards,
            [
                {"id": self.first.id, "title": "Casque", "body": "Tendez-le", "read": False},
                {"id": self.second.id, "title": "Encaisser", "body": "Recevez", "read": False},
            ],
        )

    def test_in_english_the_english_text_or_the_french_one_when_the_agency_wrote_none(self):
        cards = self._list(self._user("+237690008102", "driver", "en")).json()["cards"]
        self.assertEqual([(c["title"], c["body"]) for c in cards], [("Helmet", "Hand it over"), ("Encaisser", "Recevez")])

    def test_understood_is_kept_for_this_driver_only_and_a_second_tap_changes_nothing(self):
        driver = self._user("+237690008103", "driver")
        other = self._user("+237690008104", "driver")
        response = self._read(driver, self.first.id)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["card"]["read"])
        self.assertEqual(self._read(driver, self.first.id).status_code, 200)
        self.assertEqual(self.first.read_user_ids, driver)
        self.assertEqual(self.first.read_count, 1)
        self.assertEqual([c["read"] for c in self._list(driver).json()["cards"]], [True, False])
        self.assertEqual([c["read"] for c in self._list(other).json()["cards"]], [False, False])

    def test_an_archived_or_unknown_card_is_not_found(self):
        driver = self._user("+237690008105", "driver")
        for card_id in (self.archived.id, 999999):
            response = self._read(driver, card_id)
            self.assertEqual(response.status_code, 404)
            self.assertEqual(response.json()["error"]["code"], "TRAINING_CARD_NOT_FOUND")
        self.assertFalse(self.archived.read_user_ids)

    def test_a_passenger_or_no_token_reads_nothing(self):
        client = self._user("+237690008106", "client")
        self.assertEqual(self._list(client).status_code, 401)
        self.assertEqual(self._read(client, self.first.id).status_code, 401)
        self.assertEqual(self.url_open("/api/v1/drivers/me/training").status_code, 401)

    def test_the_default_cards_are_installed_with_their_english_text(self):
        card = self.env.ref("babana.training_card_helmet")
        self.assertTrue(card.title_en and card.body_en)

    def test_the_faq_follows_the_language_and_falls_back_to_french(self):
        Faq = self.env["babana.faq"].sudo()
        Faq.search([]).write({"active": False})
        Faq.create({"question": "Comment payer ?", "answer": "En espèces.", "question_en": "How do I pay?", "answer_en": "In cash.", "audience": "all"})
        Faq.create({"question": "Sans anglais", "answer": "Français", "audience": "all", "sequence": 20})
        english = self._user("+237690008107", "client", "en")
        french = self._user("+237690008108", "client")
        faq = lambda user: [(q["question"], q["answer"]) for q in self.url_open("/api/v1/support", headers=self._headers(user)).json()["faq"]]
        self.assertEqual(faq(english), [("How do I pay?", "In cash."), ("Sans anglais", "Français")])
        self.assertEqual(faq(french), [("Comment payer ?", "En espèces."), ("Sans anglais", "Français")])

    def test_the_installed_questions_get_their_english_without_overwriting_the_agency(self):
        payment = self.env.ref("babana.faq_client_payment")
        cancel = self.env.ref("babana.faq_client_cancel")
        self.assertEqual(payment.question_en, "How do I pay?")
        payment.write({"question_en": False, "answer_en": False})
        cancel.write({"answer_en": "Written by the agency"})
        self.env["babana.faq"]._babana_fill_default_english()
        self.assertEqual(payment.question_en, "How do I pay?")
        self.assertTrue(payment.answer_en.startswith("You pay the driver in cash"))
        self.assertEqual(cancel.answer_en, "Written by the agency")
