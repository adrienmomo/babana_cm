# Parrainage des clients par les chauffeurs (28 novembre, amoa/questions/PARRAINAGE-2026-11-28.md).
# La prime est un crédit du solde prépayé : logique financière, tous les chemins couverts
# (CLAUDE.md) -- rattachement, refus, prime, absence de prime, atomicité avec l'encaissement.
from __future__ import annotations

import base64
import json
import os
import uuid
from datetime import timedelta
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import UserError, ValidationError
from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token
from ..services import push
from ..services import referral as referral_rules


@tagged("post_install", "-at_install")
class TestReferral(HttpCase):
    def setUp(self):
        super().setUp()
        self.Referral = self.env["babana.referral"].sudo()
        self.Wallet = self.env["babana.driver.wallet.movement"].sudo()
        self.env["ir.config_parameter"].sudo().set_param(referral_rules.REWARD_AMOUNT_PARAM, "500")
        self.env["ir.config_parameter"].sudo().set_param(referral_rules.LINK_WINDOW_DAYS_PARAM, "7")

    # --- Données -----------------------------------------------------------------------------------

    def _sponsor(self, name="Paul Ekane"):
        """Un chauffeur approuvé avec un compte de connexion (pour son jeton)."""
        sub = f"sub-referral-{uuid.uuid4().hex[:8]}"
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name=name, role="driver"
        )
        driver = user._babana_driver().sudo()
        employee = self.env["hr.employee"].sudo().create({"name": name})
        driver.write({"employee_id": employee.id, "state": "approved"})
        token, _ = _issue_access_token(user)
        return driver, token

    def _other_driver(self, name="Autre Chauffeur"):
        employee = self.env["hr.employee"].sudo().create({"name": name})
        return self.env["babana.driver"].sudo().create({"employee_id": employee.id, "state": "approved"})

    def _client(self):
        phone = "+2376%08d" % (uuid.uuid4().int % 10**8)
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")
        token, _ = _issue_access_token(user)
        return user, token

    def _settled_ride(self, client_partner, driver, *, amount=1200):
        ride = self.env["babana.ride"].sudo().action_request(
            {"client_id": client_partner.id, "pickup_latitude": 4.05, "pickup_longitude": 9.70, "dropoff_latitude": 4.06, "dropoff_longitude": 9.77}
        )
        ride.action_propose(by_partner=client_partner, driver=driver)
        ride.action_accept(by_driver=driver)
        ride.action_start(by_driver=driver)
        ride.action_complete(by_driver=driver, final_amount=amount)
        ride.action_settle(by_driver=driver, amount_collected=amount)
        return ride

    def _get(self, path, token):
        return self.url_open(path, headers={"Authorization": f"Bearer {token}"})

    def _apply(self, token, code):
        return self.url_open(
            "/api/v1/clients/me/referral",
            data=json.dumps({"code": code}).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )

    # --- Code du chauffeur (tâche 128) ---------------------------------------------------------------

    def test_every_driver_gets_a_distinct_code_in_the_unambiguous_alphabet(self):
        codes = {self._other_driver(f"Chauffeur {i}").referral_code for i in range(20)}
        self.assertEqual(len(codes), 20)
        for code in codes:
            self.assertEqual(len(code), referral_rules.CODE_LENGTH)
            self.assertTrue(set(code) <= set(referral_rules.CODE_ALPHABET))
            self.assertFalse(set(code) & set("01OIL"))

    def test_two_drivers_can_never_share_a_code(self):
        driver = self._other_driver()
        other = self._other_driver("Second")
        with self.assertRaises(Exception), self.cr.savepoint():
            driver.write({"referral_code": other.referral_code})
            driver.flush_recordset()

    def test_typed_codes_are_normalised(self):
        self.assertEqual(referral_rules.normalize_code(" ab-c 234 "), "ABC234")
        self.assertIsNone(referral_rules.normalize_code("ABC23"))
        self.assertIsNone(referral_rules.normalize_code("ABC230"))  # 0 n'est pas dans l'alphabet
        self.assertIsNone(referral_rules.normalize_code(None))

    def test_the_driver_sees_a_masked_phone_number(self):
        self.assertEqual(referral_rules.mask_phone("+237612345678"), "+237 6••••••78")
        self.assertEqual(referral_rules.mask_phone("612345678"), "6••••••78")
        self.assertIsNone(referral_rules.mask_phone(None))

    # --- Partage (tâche 129) : GET /drivers/me/referral ------------------------------------------------

    def test_the_driver_reads_his_code_link_and_a_scannable_qr_code(self):
        driver, token = self._sponsor()
        response = self._get("/api/v1/drivers/me/referral", token)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["code"], driver.referral_code)
        self.assertEqual(body["link"], f"https://{os.environ['BABANA_DOMAIN']}/r/{driver.referral_code}")
        self.assertTrue(base64.b64decode(body["qrCodePng"]).startswith(b"\x89PNG"))
        self.assertEqual(body["rewardAmount"], 500)
        self.assertEqual(body["linkWindowDays"], 7)
        self.assertEqual(body["summary"], {"referredCount": 0, "pendingCount": 0, "rewardedCount": 0, "earnedTotal": 0})
        self.assertEqual(body["referrals"], [])

    def test_a_client_account_cannot_read_a_driver_referral(self):
        _user, token = self._client()
        self.assertEqual(self._get("/api/v1/drivers/me/referral", token).status_code, 401)

    def test_without_a_token_nothing_is_read(self):
        self.assertEqual(self.url_open("/api/v1/drivers/me/referral").status_code, 401)
        self.assertEqual(self.url_open("/api/v1/clients/me/referral").status_code, 401)

    # --- Rattachement (tâche 130) : POST /clients/me/referral -------------------------------------------

    def test_a_new_client_links_himself_to_the_driver_by_code(self):
        driver, _ = self._sponsor()
        user, token = self._client()

        before = self._get("/api/v1/clients/me/referral", token).json()
        self.assertIsNone(before["sponsor"])
        self.assertTrue(before["canEnterCode"])
        self.assertIsNotNone(before["enterCodeUntil"])

        response = self._apply(token, driver.referral_code.lower())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"sponsor": {"firstName": "Paul"}, "canEnterCode": False, "enterCodeUntil": None})
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        self.assertEqual((referral.driver_id, referral.state, referral.code), (driver, "pending", driver.referral_code))

    def test_sending_the_same_code_again_is_harmless(self):
        driver, _ = self._sponsor()
        user, token = self._client()
        self._apply(token, driver.referral_code)
        self.assertEqual(self._apply(token, driver.referral_code).status_code, 200)
        self.assertEqual(self.Referral.search_count([("client_partner_id", "=", user.partner_id.id)]), 1)

    def test_a_client_has_one_sponsor_only(self):
        driver, _ = self._sponsor()
        second, _ = self._sponsor("Jean Mbarga")
        _user, token = self._client()
        self._apply(token, driver.referral_code)
        response = self._apply(token, second.referral_code)
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (409, "REFERRAL_ALREADY_LINKED"))

    def test_an_unknown_code_is_refused(self):
        _user, token = self._client()
        for code in ("ZZZZZZ", "pas un code"):
            response = self._apply(token, code)
            self.assertEqual((response.status_code, response.json()["error"]["code"]), (404, "REFERRAL_CODE_UNKNOWN"))

    def test_the_code_of_a_driver_who_is_not_approved_is_unknown(self):
        driver, _ = self._sponsor()
        driver.write({"state": "suspended"})
        _user, token = self._client()
        self.assertEqual(self._apply(token, driver.referral_code).json()["error"]["code"], "REFERRAL_CODE_UNKNOWN")

    def test_a_driver_account_cannot_be_referred(self):
        driver, _ = self._sponsor()
        _other, other_token = self._sponsor("Jean Mbarga")
        response = self._apply(other_token, driver.referral_code)
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (403, "REFERRAL_NOT_ALLOWED"))
        self.assertEqual(self._get("/api/v1/clients/me/referral", other_token).status_code, 403)

    def test_the_code_must_be_entered_within_the_window_after_signing_up(self):
        driver, _ = self._sponsor()
        user, token = self._client()
        self.env.cr.execute(
            "UPDATE res_users SET create_date = %s WHERE id = %s",
            (fields.Datetime.now() - timedelta(days=8), user.id),
        )
        user.invalidate_recordset(["create_date"])
        self.assertFalse(self._get("/api/v1/clients/me/referral", token).json()["canEnterCode"])
        response = self._apply(token, driver.referral_code)
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (409, "REFERRAL_WINDOW_CLOSED"))

    def test_the_window_is_a_setting(self):
        user, _token = self._client()
        self.env["ir.config_parameter"].sudo().set_param(referral_rules.LINK_WINDOW_DAYS_PARAM, "30")
        self.assertEqual(self.Referral._babana_link_deadline(user), user.create_date + timedelta(days=30))

    def test_a_client_who_already_settled_a_ride_is_not_new(self):
        driver, _ = self._sponsor()
        user, token = self._client()
        self._settled_ride(user.partner_id, self._other_driver())
        response = self._apply(token, driver.referral_code)
        self.assertEqual(response.json()["error"]["code"], "REFERRAL_WINDOW_CLOSED")

    def test_a_malformed_body_is_a_validation_error(self):
        _user, token = self._client()
        response = self.url_open(
            "/api/v1/clients/me/referral", data=b"{}", headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        )
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (400, "VALIDATION_ERROR"))

    # --- Prime (tâche 131) : la première course réglée avec un autre chauffeur -----------------------------

    def _linked(self):
        driver, token = self._sponsor()
        user, client_token = self._client()
        self._apply(client_token, driver.referral_code)
        return driver, token, user

    def test_the_first_ride_settled_with_another_driver_credits_the_sponsor(self):
        sponsor, _token, user = self._linked()
        with patch.object(push, "notify_users_async") as notify:
            ride = self._settled_ride(user.partner_id, self._other_driver())

        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        self.assertEqual((referral.state, referral.reward_ride_id, referral.reward_amount), ("rewarded", ride, 500))
        movement = referral.reward_movement_id
        self.assertEqual((movement.driver_id, movement.movement_type, movement.amount, movement.ride_id), (sponsor, "referral", 500, ride))
        sponsor.invalidate_recordset()
        self.assertEqual(sponsor.wallet_balance, 500)
        # Le parrain l'apprend par une notification, sans montant à l'écran (L7-02).
        sponsor_calls = [c for c in notify.call_args_list if c.args[1] == sponsor.user_id]
        self.assertEqual(len(sponsor_calls), 1)
        self.assertNotIn("500", sponsor_calls[0].args[2].body)

    def test_the_reward_is_paid_once(self):
        sponsor, _token, user = self._linked()
        other = self._other_driver()
        self._settled_ride(user.partner_id, other)
        self._settled_ride(user.partner_id, other)
        self.assertEqual(self.Wallet.search_count([("driver_id", "=", sponsor.id), ("movement_type", "=", "referral")]), 1)

    def test_a_ride_with_the_sponsor_himself_earns_nothing_and_the_referral_waits(self):
        sponsor, _token, user = self._linked()
        self._settled_ride(user.partner_id, sponsor)
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        self.assertEqual(referral.state, "pending")
        self.assertFalse(self.Wallet.search([("driver_id", "=", sponsor.id), ("movement_type", "=", "referral")]))

        ride = self._settled_ride(user.partner_id, self._other_driver())
        self.assertEqual((referral.state, referral.reward_ride_id), ("rewarded", ride))

    def test_the_reward_amount_is_a_setting(self):
        self.env["ir.config_parameter"].sudo().set_param(referral_rules.REWARD_AMOUNT_PARAM, "1000")
        sponsor, _token, user = self._linked()
        self._settled_ride(user.partner_id, self._other_driver())
        sponsor.invalidate_recordset()
        self.assertEqual(sponsor.wallet_balance, 1000)

    def test_a_zero_reward_pauses_the_programme_and_keeps_the_referral_waiting(self):
        self.env["ir.config_parameter"].sudo().set_param(referral_rules.REWARD_AMOUNT_PARAM, "0")
        _sponsor, _token, user = self._linked()
        self._settled_ride(user.partner_id, self._other_driver())
        self.assertEqual(self.Referral.search([("client_partner_id", "=", user.partner_id.id)]).state, "pending")

    def test_a_client_without_a_sponsor_changes_nothing_at_settlement(self):
        user, _token = self._client()
        count = self.Wallet.search_count([("movement_type", "=", "referral")])
        self._settled_ride(user.partner_id, self._other_driver())
        self.assertEqual(self.Wallet.search_count([("movement_type", "=", "referral")]), count)

    def test_a_cancelled_referral_earns_nothing(self):
        sponsor, _token, user = self._linked()
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        referral.write({"cancel_reason": "Faux compte"})
        referral.action_cancel()
        self._settled_ride(user.partner_id, self._other_driver())
        self.assertEqual(referral.state, "cancelled")
        sponsor.invalidate_recordset()
        self.assertEqual(sponsor.wallet_balance, 0)

    def test_the_reward_is_undone_with_a_settlement_that_fails(self):
        """Dans le savepoint de l'encaissement : un effet qui échoue après la prime la défait."""
        sponsor, _token, user = self._linked()
        other = self._other_driver()
        ride = self.env["babana.ride"].sudo().action_request(
            {"client_id": user.partner_id.id, "pickup_latitude": 4.05, "pickup_longitude": 9.70, "dropoff_latitude": 4.06, "dropoff_longitude": 9.77}
        )
        ride.action_propose(by_partner=user.partner_id, driver=other)
        ride.action_accept(by_driver=other)
        ride.action_start(by_driver=other)
        ride.action_complete(by_driver=other, final_amount=1200)

        Referral = type(self.Referral)
        real = Referral._babana_reward_on_settle

        def reward_then_fail(self, ride):
            real(self, ride)
            raise UserError("effet ultérieur simulé")

        with patch.object(push, "notify_users_async") as notify, patch.object(Referral, "_babana_reward_on_settle", reward_then_fail):
            with self.assertRaises(UserError):
                ride.action_settle(by_driver=other, amount_collected=1200)

        notify.assert_not_called()
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        referral.invalidate_recordset()
        ride.invalidate_recordset()
        self.assertEqual((ride.state, referral.state), ("completed", "pending"))
        self.assertFalse(self.Wallet.search([("driver_id", "=", sponsor.id)]))

    # --- Enregistrement et historique (tâches 132, 133) ------------------------------------------------

    def test_the_driver_sees_his_referrals_and_rewards(self):
        sponsor, token, user = self._linked()
        _second_user, second_token = self._client()
        self._apply(second_token, sponsor.referral_code)
        self._settled_ride(user.partner_id, self._other_driver())

        body = self._get("/api/v1/drivers/me/referral", token).json()
        self.assertEqual(body["summary"], {"referredCount": 2, "pendingCount": 1, "rewardedCount": 1, "earnedTotal": 500})
        by_state = {entry["state"]: entry for entry in body["referrals"]}
        self.assertEqual(by_state["rewarded"]["rewardAmount"], 500)
        self.assertIsNotNone(by_state["rewarded"]["rewardedAt"])
        self.assertIsNone(by_state["pending"]["rewardAmount"])
        # Le numéro du filleul n'est jamais livré en entier.
        self.assertNotIn(user.partner_id.babana_phone, json.dumps(body))
        self.assertIn("••", by_state["rewarded"]["clientLabel"])

    def test_the_wallet_lists_the_reward(self):
        sponsor, token, user = self._linked()
        self._settled_ride(user.partner_id, self._other_driver())
        movements = self._get("/api/v1/drivers/me/wallet", token).json()["movements"]
        self.assertEqual([(m["type"], m["amount"]) for m in movements], [("referral", 500)])

    def test_a_referral_changes_state_only_through_its_transitions(self):
        _sponsor, _token, user = self._linked()
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        with self.assertRaises(UserError):
            referral.write({"state": "rewarded"})
        with self.assertRaises(UserError):
            referral.unlink()

    def test_cancelling_needs_a_reason_and_a_pending_referral(self):
        _sponsor, _token, user = self._linked()
        referral = self.Referral.search([("client_partner_id", "=", user.partner_id.id)])
        with self.assertRaises(UserError):
            referral.action_cancel()
        self._settled_ride(user.partner_id, self._other_driver())
        with self.assertRaises(UserError):
            referral.write({"cancel_reason": "trop tard"})
        with self.assertRaises(UserError):
            referral.action_cancel()

    def test_a_reward_movement_is_a_credit_tied_to_a_ride(self):
        driver = self._other_driver()
        with self.assertRaises(ValidationError):
            self.Wallet.create({"driver_id": driver.id, "movement_type": "referral", "amount": 500})

    # --- Performances (tâche 134) ------------------------------------------------------------------------

    def test_the_back_office_counts_each_drivers_referrals(self):
        sponsor, _token, user = self._linked()
        _second_user, second_token = self._client()
        self._apply(second_token, sponsor.referral_code)
        self._settled_ride(user.partner_id, self._other_driver())
        sponsor.invalidate_recordset()
        self.assertEqual(
            (sponsor.referral_count, sponsor.referral_pending_count, sponsor.referral_rewarded_count, sponsor.referral_earned),
            (2, 1, 1, 500),
        )
