# Suppression du compte (ACCOUNT-DELETION, 20 décembre) -- exigée par Google Play pour tout compte
# créé dans l'app. Client : immédiate depuis l'app. Chauffeur : une demande, que l'agence traite une
# fois la moto rendue et le solde à zéro. Ce que la page https://babana.dev/suppression-compte promet :
# profil, numéro, nom, photos et documents, selfies, jetons de notification et tracés GPS effacés ;
# courses et paiements gardés.
from __future__ import annotations

import json
from unittest.mock import patch

from odoo.exceptions import UserError
from odoo.tests.common import HttpCase, tagged

from ..models.res_users_deletion import DELETED_ACCOUNT_NAME


@tagged("post_install", "-at_install")
class TestAccountDeletion(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _delete(self, token):
        return self.url_open(
            # url_open ne fait un POST qu'avec un corps non vide.
            "/api/v1/me/delete-account", data=b"{}", headers={"Authorization": f"Bearer {token}"}
        )

    def _me(self, token):
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    def _client(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")
        user._babana_set_client_name("Awa Test")
        return user

    def _request_ride(self, partner):
        return self.env["babana.ride"].sudo().action_request(
            {
                "client_id": partner.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
            }
        )

    def _driver(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="driver")
        driver = user._babana_driver()
        employee = self.env["hr.employee"].sudo().create({"name": "Chauffeur Suppression"})
        driver.sudo().write({"employee_id": employee.id, "state": "approved"})
        return user, driver

    # --- Client ---------------------------------------------------------------------------------

    def test_a_client_account_is_anonymised_and_archived_at_once(self):
        user = self._client("+237690002101")
        partner = user.partner_id
        token = self._token(user)
        self.env["babana.device.token"].sudo().create({"user_id": user.id, "token": "fcm-x", "platform": "android"})

        response = self._delete(token)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {"status": "deleted", "requestedAt": None})
        user.invalidate_recordset()
        partner.invalidate_recordset()
        self.assertFalse(user.active)
        self.assertEqual(partner.name, DELETED_ACCOUNT_NAME)
        self.assertFalse(partner.babana_phone)
        self.assertFalse(partner.babana_phone_verified)
        self.assertFalse(self.env["babana.device.token"].sudo().search([("user_id", "=", user.id)]))
        self.assertTrue(
            self.env["babana.audit.log"].sudo().search([("event", "=", "account_deleted"), ("res_id", "=", user.id)])
        )

    def test_after_deletion_the_session_is_worthless(self):
        user = self._client("+237690002102")
        token = self._token(user)
        self.assertEqual(self._delete(token).status_code, 200)
        self.assertEqual(self._me(token).status_code, 401)
        self.assertFalse(
            self.env["babana.token"].sudo().search([("user_id", "=", user.id), ("state", "=", "active")])
        )

    def test_the_freed_number_opens_a_brand_new_account(self):
        user = self._client("+237690002103")
        self.assertEqual(self._delete(self._token(user)).status_code, 200)

        again = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690002103", role="client")

        self.assertNotEqual(again.id, user.id)
        self.assertTrue(again.active)
        self.assertIs(again._babana_name_required(), True)

    def test_past_rides_are_kept_without_identity_and_their_gps_routes_are_erased(self):
        user = self._client("+237690002104")
        ride = self._request_ride(user.partner_id)
        ride.sudo().action_cancel(actor_role="client", actor_record=user.partner_id)
        self.env["babana.ride.track"].sudo().create({"ride_id": ride.id, "source": "realtime", "points_json": "[]"})

        self.assertEqual(self._delete(self._token(user)).status_code, 200)

        ride.invalidate_recordset()
        self.assertTrue(ride.exists())
        self.assertEqual(ride.client_id.name, DELETED_ACCOUNT_NAME)
        self.assertFalse(self.env["babana.ride.track"].sudo().search([("ride_id", "=", ride.id)]))

    def test_a_ride_in_progress_refuses_the_deletion_and_nothing_changes(self):
        user = self._client("+237690002105")
        self._request_ride(user.partner_id)

        response = self._delete(self._token(user))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "ACCOUNT_HAS_ACTIVE_RIDE")
        self.assertTrue(user.active)
        self.assertEqual(user.partner_id.name, "Awa Test")

    def test_the_client_photo_file_is_deleted_after_commit_only(self):
        user = self._client("+237690002106")
        user.partner_id.sudo().babana_photo_key = "clients/1/profile_photo/x.jpg"
        with patch("odoo.addons.babana.models.res_users_deletion.storage.delete") as delete:
            user._babana_delete_account()
            delete.assert_not_called()
            self.env.cr.postcommit.run()
        delete.assert_called_once_with("clients/1/profile_photo/x.jpg")

    def test_without_a_token_nothing_happens(self):
        response = self.url_open("/api/v1/me/delete-account", data=b"{}")
        self.assertEqual(response.status_code, 401)

    # --- Chauffeur ------------------------------------------------------------------------------

    def test_a_driver_only_requests_the_deletion_and_the_date_stays_the_first(self):
        user, driver = self._driver("+237690002201")
        token = self._token(user)

        first = self._delete(token)
        second = self._delete(token)

        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(first.json()["status"], "requested")
        self.assertTrue(first.json()["requestedAt"])
        self.assertEqual(second.json()["requestedAt"], first.json()["requestedAt"])
        self.assertTrue(user.active)
        self.assertEqual(self._me(token).json()["deletionRequestedAt"], first.json()["requestedAt"])

    def test_a_driver_without_request_carries_a_null_date(self):
        user, _driver = self._driver("+237690002202")
        self.assertIsNone(self._me(self._token(user)).json()["deletionRequestedAt"])

    def test_the_agency_cannot_delete_while_a_motorcycle_or_a_balance_remains(self):
        user, driver = self._driver("+237690002203")
        driver._babana_request_deletion()
        motorcycle = self.env["babana.motorcycle"].sudo().create({"license_plate": "LT-9901-DL"})
        motorcycle.write({"driver_id": driver.id})
        self.env["babana.driver.wallet.topup.wizard"].sudo().create(
            {"driver_id": driver.id, "amount": 2000, "reference": "R-DEL"}
        ).action_confirm()

        with self.assertRaises(UserError) as caught:
            driver.action_babana_delete_account()

        message = str(caught.exception)
        self.assertIn("LT-9901-DL", message)
        self.assertIn("solde", message)
        self.assertTrue(user.active)
        self.assertFalse(driver.deleted_at)

    def test_the_agency_deletes_a_settled_driver_documents_and_selfies_included(self):
        user, driver = self._driver("+237690002204")
        driver._babana_request_deletion()
        self.env["babana.driver.document"].sudo().create(
            {"driver_id": driver.id, "document_type": "id_card", "storage_key": "drivers/x/license/a.jpg"}
        )
        self.env["babana.driver.selfie"].sudo().create({"driver_id": driver.id, "storage_key": "drivers/x/selfie/b.jpg"})

        with patch("odoo.addons.babana.models.res_users_deletion.storage.delete") as delete:
            driver.action_babana_delete_account()
            self.env.cr.postcommit.run()

        self.assertTrue(driver.deleted_at)
        self.assertEqual(driver.state, "rejected")
        self.assertFalse(driver.is_online)
        self.assertFalse(user.active)
        self.assertEqual(user.partner_id.name, DELETED_ACCOUNT_NAME)
        self.assertFalse(self.env["babana.driver.document"].sudo().search([("driver_id", "=", driver.id)]))
        self.assertFalse(self.env["babana.driver.selfie"].sudo().search([("driver_id", "=", driver.id)]))
        self.assertEqual(
            sorted(call.args[0] for call in delete.call_args_list),
            ["drivers/x/license/a.jpg", "drivers/x/selfie/b.jpg"],
        )
        with self.assertRaises(UserError):
            driver.action_babana_delete_account()

    def test_a_driver_with_a_ride_in_progress_cannot_request(self):
        user, driver = self._driver("+237690002205")
        client = self._client("+237690002206")
        ride = self._request_ride(client.partner_id)
        ride.sudo().action_propose(by_partner=client.partner_id, driver=driver)

        response = self._delete(self._token(user))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "ACCOUNT_HAS_ACTIVE_RIDE")
        self.assertFalse(driver.deletion_requested_at)

    def test_the_payload_body_is_ignored(self):
        user = self._client("+237690002107")
        response = self.url_open(
            "/api/v1/me/delete-account",
            data=json.dumps({"anything": 1}).encode(),
            headers={"Authorization": f"Bearer {self._token(user)}", "Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 200)
