# Messagerie de course (RIDE-CHAT, code/docs/ride-chat.md) -- côté Odoo. Les parcours complets
# (envoi, idempotence, lecture partielle, compteur) sont couverts contre le vrai serveur par
# test/http-contract/endpoint-coverage.test.ts ; ici, ce qui ne se voit que de l'intérieur :
# D54, les lectures passent par l'appelant, si bien que les règles d'enregistrement sont la
# garde réelle et non une seconde ligne qui ne s'exécute jamais. Jetons émis directement
# (_issue_access_token), même patron que test_incident.py.
from __future__ import annotations

import json
import uuid

from odoo import fields
from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestRideChatController(HttpCase):
    def _make_client_user(self, sub):
        from ..controllers.auth import _issue_access_token

        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Awa Chat", role="client"
        )
        token, _ = _issue_access_token(user)
        return token, user

    def _make_driver_user(self, sub):
        from ..controllers.auth import _issue_access_token

        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Emmanuel Chat", role="driver"
        )
        driver = user._babana_driver()
        employee = self.env["hr.employee"].create({"name": "Emmanuel Chat"})
        driver.sudo().write({"employee_id": employee.id, "state": "approved"})
        token, _ = _issue_access_token(user)
        return token, user, driver

    def _make_ride(self, client_partner, driver):
        return (
            self.env["babana.ride"]
            .with_context(babana_allow_state_write=True)
            .create(
                {
                    "client_id": client_partner.id,
                    "driver_id": driver.id,
                    "state": "assigned",
                    "assigned_at": fields.Datetime.now(),
                    "pickup_latitude": 4.0483,
                    "pickup_longitude": 9.7043,
                    "dropoff_latitude": 4.0611,
                    "dropoff_longitude": 9.7679,
                }
            )
        )

    def _make_message(self, ride, sender, text):
        return self.env["babana.ride.message"].sudo().create(
            {"ride_id": ride.id, "sender": sender, "request_id": str(uuid.uuid4()), "text": text}
        )

    def _get(self, ride, token, query=""):
        return self.url_open(
            f"/api/v1/rides/{ride.public_id}/chat{query}",
            headers={"Authorization": f"Bearer {token}"},
        )

    def _post_read(self, ride, token, through):
        return self.url_open(
            f"/api/v1/rides/{ride.public_id}/chat/read",
            data=json.dumps({"through": through}).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )

    def _hide_from_everyone_but_superuser(self, model):
        # Règle globale (sans groupe) : elle s'ajoute en ET à toutes les autres et ne laisse
        # rien voir à quiconque lit à son propre nom. Une lecture en sudo l'ignore -- c'est
        # précisément ce que ces tests distinguent.
        self.env["ir.rule"].sudo().create({
            "name": f"test : {model} invisible",
            "model_id": self.env["ir.model"]._get_id(model),
            "domain_force": "[('id', '=', 0)]",
        })

    def _setup(self, suffix):
        client_token, client_user = self._make_client_user(f"sub-chat-client-{suffix}")
        driver_token, _driver_user, driver = self._make_driver_user(f"sub-chat-driver-{suffix}")
        ride = self._make_ride(client_user.partner_id, driver)
        return client_token, driver_token, ride

    # --- Les deux participants lisent la conversation ---------------------------------------

    def test_client_reads_the_conversation_of_their_ride(self):
        client_token, _driver_token, ride = self._setup("1")
        self._make_message(ride, "driver", "Je suis devant")

        response = self._get(ride, client_token)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([m["text"] for m in body["messages"]], ["Je suis devant"])
        self.assertEqual(body["unread"], 1)
        self.assertEqual(body["interlocutor"], "Emmanuel Chat")
        self.assertTrue(body["writable"])

    def test_driver_reads_the_conversation_of_their_ride(self):
        _client_token, driver_token, ride = self._setup("2")
        self._make_message(ride, "client", "Je suis devant la pharmacie")

        response = self._get(ride, driver_token)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([m["text"] for m in body["messages"]], ["Je suis devant la pharmacie"])
        self.assertEqual(body["unread"], 1)
        self.assertEqual(body["interlocutor"], "Awa Chat")

    def test_participant_marks_received_messages_read(self):
        client_token, _driver_token, ride = self._setup("3")
        message = self._make_message(ride, "driver", "J'arrive")

        response = self._post_read(ride, client_token, message.id)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["unread"], 0)
        self.assertTrue(message.read_at)

    def test_driver_on_an_internal_admin_account_reads_the_conversation(self):
        # Cas réel du serveur de développement : un chauffeur testeur rattaché à un compte
        # interne administrateur. Hors portail, il lit avec les droits de son groupe.
        client_token, client_user = self._make_client_user("sub-chat-client-7")
        driver_token, driver_user, driver = self._make_driver_user("sub-chat-driver-7")
        driver_user.sudo().write({"groups_id": [(6, 0, [
            self.env.ref("base.group_user").id, self.env.ref("babana.group_babana_admin").id,
        ])]})
        ride = self._make_ride(client_user.partner_id, driver)
        self._make_message(ride, "client", "Bonjour")

        response = self._get(ride, driver_token)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([m["text"] for m in response.json()["messages"]], ["Bonjour"])

    def test_stranger_gets_ride_not_found(self):
        _client_token, _driver_token, ride = self._setup("4")
        stranger_token, _ = self._make_client_user("sub-chat-stranger-4")

        response = self._get(ride, stranger_token)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "RIDE_NOT_FOUND")

    # --- D54 : les règles d'enregistrement sont sur le chemin -------------------------------

    def test_ride_lookup_goes_through_the_caller(self):
        client_token, _driver_token, ride = self._setup("5")
        self._hide_from_everyone_but_superuser("babana.ride")

        response = self._get(ride, client_token)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "RIDE_NOT_FOUND")

    def test_message_reads_go_through_the_caller(self):
        client_token, _driver_token, ride = self._setup("6")
        message = self._make_message(ride, "driver", "Où êtes-vous ?")
        self._hide_from_everyone_but_superuser("babana.ride.message")

        listing = self._get(ride, client_token)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["messages"], [])
        self.assertEqual(listing.json()["unread"], 0)

        marked = self._post_read(ride, client_token, message.id)
        self.assertEqual(marked.status_code, 400)
        self.assertFalse(message.read_at)
