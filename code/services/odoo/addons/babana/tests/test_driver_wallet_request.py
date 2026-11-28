# Demandes de recharge et de retrait du solde (28 novembre). Logique financière (lot L5) : tous
# les chemins -- demande, refus de demande, validation, refus au back-office, fonds disponibles.
from __future__ import annotations

import json
import uuid
from unittest.mock import patch

from odoo.exceptions import UserError
from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token
from ..models.babana_driver_wallet import MIN_BALANCE_PARAM
from ..services import push


@tagged("post_install", "-at_install")
class TestDriverWalletRequest(HttpCase):
    def setUp(self):
        super().setUp()
        self.Request = self.env["babana.driver.wallet.request"].sudo()
        self.Movement = self.env["babana.driver.wallet.movement"].sudo()
        self.env["ir.config_parameter"].sudo().set_param(MIN_BALANCE_PARAM, "0")
        self.driver, self.token = self._driver()

    def _driver(self, name="Jean Mbappe"):
        sub = f"sub-wallet-{uuid.uuid4().hex[:8]}"
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name=name, role="driver"
        )
        driver = user._babana_driver().sudo()
        employee = self.env["hr.employee"].sudo().create({"name": name})
        driver.write({"employee_id": employee.id, "state": "approved"})
        token, _ = _issue_access_token(user)
        return driver, token

    def _topup(self, amount, reference="R-1"):
        return self.Movement.create(
            {"driver_id": self.driver.id, "movement_type": "topup", "amount": amount, "reference": reference}
        )

    def _post(self, body, token=None):
        return self.url_open(
            "/api/v1/drivers/me/wallet/requests",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {token or self.token}", "Content-Type": "application/json"},
        )

    def _wallet(self):
        response = self.url_open("/api/v1/drivers/me/wallet", headers={"Authorization": f"Bearer {self.token}"})
        self.assertEqual(response.status_code, 200)
        return response.json()

    # --- Lecture du solde -------------------------------------------------------------------------

    def test_the_wallet_says_what_can_be_withdrawn_and_how_far_from_the_block(self):
        self._topup(5000)
        body = self._wallet()
        self.assertEqual(body["balance"], 5000)
        self.assertEqual(body["availableForWithdrawal"], 5000)
        self.assertEqual(body["marginBeforeBlock"], 5000)
        self.assertFalse(body["blocked"])
        self.assertEqual(body["requests"], [])

    def test_at_the_minimum_the_driver_is_blocked_and_nothing_is_withdrawable(self):
        body = self._wallet()
        self.assertEqual(body["balance"], 0)
        self.assertTrue(body["blocked"])
        self.assertEqual(body["availableForWithdrawal"], 0)

    def test_a_negative_minimum_is_an_overdraft_never_cash_to_withdraw(self):
        self.env["ir.config_parameter"].sudo().set_param(MIN_BALANCE_PARAM, "-500")
        self._topup(300)
        body = self._wallet()
        self.assertEqual(body["marginBeforeBlock"], 800)
        self.assertEqual(body["availableForWithdrawal"], 300)

    def test_a_positive_minimum_stays_in_the_wallet(self):
        self.env["ir.config_parameter"].sudo().set_param(MIN_BALANCE_PARAM, "1000")
        self._topup(5000)
        self.assertEqual(self._wallet()["availableForWithdrawal"], 4000)

    # --- Demande depuis l'app ---------------------------------------------------------------------

    def test_a_topup_request_is_recorded_pending_without_moving_the_balance(self):
        response = self._post({"type": "topup", "amount": 5000})
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertEqual(body["balance"], 0)
        self.assertEqual(len(body["requests"]), 1)
        self.assertEqual(body["requests"][0]["type"], "topup")
        self.assertEqual(body["requests"][0]["state"], "pending")
        self.assertEqual(body["requests"][0]["amount"], 5000)

    def test_only_one_pending_request_per_type(self):
        self.assertEqual(self._post({"type": "topup", "amount": 5000}).status_code, 201)
        second = self._post({"type": "topup", "amount": 2000})
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error"]["code"], "WALLET_REQUEST_PENDING")
        self.assertEqual(self.Request.search_count([("driver_id", "=", self.driver.id)]), 1)

    def test_a_withdrawal_is_bounded_by_the_available_funds(self):
        self._topup(3000)
        too_much = self._post({"type": "withdrawal", "amount": 3001})
        self.assertEqual(too_much.status_code, 409)
        self.assertEqual(too_much.json()["error"]["code"], "WALLET_INSUFFICIENT_FUNDS")
        ok = self._post({"type": "withdrawal", "amount": 3000})
        self.assertEqual(ok.status_code, 201)
        # Le retrait en attente est réservé : plus rien de disponible.
        self.assertEqual(ok.json()["availableForWithdrawal"], 0)
        self.assertEqual(ok.json()["balance"], 3000)

    def test_bad_requests_are_refused(self):
        for body in ({"type": "gift", "amount": 100}, {"type": "topup", "amount": 0}, {"type": "topup", "amount": -5},
                     {"type": "topup", "amount": 10.5}, {"type": "topup"}, {"type": "topup", "amount": True}):
            response = self._post(body)
            self.assertEqual(response.status_code, 400, body)
            self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(self.Request.search_count([("driver_id", "=", self.driver.id)]), 0)

    def test_a_request_needs_a_driver_account(self):
        response = self.url_open(
            "/api/v1/drivers/me/wallet/requests",
            data=json.dumps({"type": "topup", "amount": 100}).encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 401)

    # --- Traitement au back-office ----------------------------------------------------------------

    def test_validating_a_topup_credits_the_wallet_with_the_receipt(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        with patch.object(push, "notify_users_async") as notify:
            movement = request._babana_complete("R-0099")
        self.assertEqual(request.state, "done")
        self.assertEqual(movement.movement_type, "topup")
        self.assertEqual(movement.amount, 5000)
        self.assertEqual(movement.reference, "R-0099")
        self.assertEqual(self.driver.wallet_balance, 5000)
        notify.assert_called_once()
        message = notify.call_args.args[2]
        self.assertNotIn("5000", message.body + message.title)  # L7-02 : aucun montant
        self.assertEqual(self._wallet()["requests"][0]["state"], "done")

    def test_validating_a_withdrawal_debits_the_wallet(self):
        self._topup(4000)
        request = self.Request._babana_request(self.driver, "withdrawal", 1500)
        with patch.object(push, "notify_users_async"):
            movement = request._babana_complete("R-0100")
        self.assertEqual(movement.movement_type, "withdrawal")
        self.assertEqual(movement.amount, -1500)
        self.assertEqual(self.driver.wallet_balance, 2500)
        self.assertEqual(self._wallet()["availableForWithdrawal"], 2500)

    def test_a_withdrawal_is_rechecked_at_validation(self):
        self._topup(2000)
        request = self.Request._babana_request(self.driver, "withdrawal", 2000)
        # Des commissions sont passées depuis la demande.
        self.Movement.create({"driver_id": self.driver.id, "movement_type": "adjustment", "amount": -500, "note": "Correction"})
        with self.assertRaises(UserError):
            request._babana_complete("R-0101")
        self.assertEqual(request.state, "pending")
        self.assertEqual(self.driver.wallet_balance, 1500)

    def test_validation_needs_a_receipt_number(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        with self.assertRaises(UserError):
            request._babana_complete("  ")
        self.assertEqual(request.state, "pending")

    def test_a_rejected_request_says_why_and_never_moves_the_balance(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        with self.assertRaises(UserError):
            request._babana_reject("")
        with patch.object(push, "notify_users_async") as notify:
            request._babana_reject("Chauffeur jamais venu à l'agence")
        self.assertEqual(request.state, "rejected")
        self.assertEqual(self.driver.wallet_balance, 0)
        notify.assert_called_once()
        entry = self._wallet()["requests"][0]
        self.assertEqual(entry["state"], "rejected")
        self.assertEqual(entry["rejectReason"], "Chauffeur jamais venu à l'agence")
        # Une demande refusée libère la place : une nouvelle peut être faite.
        self.assertEqual(self._post({"type": "topup", "amount": 5000}).status_code, 201)

    def test_a_processed_request_cannot_be_processed_again(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        with patch.object(push, "notify_users_async"):
            request._babana_complete("R-1")
            with self.assertRaises(UserError):
                request._babana_complete("R-2")
            with self.assertRaises(UserError):
                request._babana_reject("trop tard")
        self.assertEqual(self.driver.wallet_balance, 5000)

    def test_a_request_is_never_edited_nor_deleted(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        with self.assertRaises(UserError):
            request.write({"amount": 9000})
        with self.assertRaises(UserError):
            request.write({"state": "done"})
        with self.assertRaises(UserError):
            request.unlink()

    def test_the_back_office_wizard_validates_or_rejects(self):
        request = self.Request._babana_request(self.driver, "topup", 5000)
        Wizard = self.env["babana.driver.wallet.request.wizard"].sudo()
        with patch.object(push, "notify_users_async"):
            Wizard.create({"request_id": request.id, "decision": "complete", "reference": "R-7"}).action_confirm()
        self.assertEqual(request.state, "done")
        other = self.Request._babana_request(self.driver, "topup", 1000)
        with patch.object(push, "notify_users_async"):
            Wizard.create({"request_id": other.id, "decision": "reject", "reason": "Doublon"}).action_confirm()
        self.assertEqual(other.state, "rejected")

    def test_a_withdrawal_movement_is_always_a_debit(self):
        with self.assertRaises(Exception), self.cr.savepoint():
            self.Movement.create({"driver_id": self.driver.id, "movement_type": "withdrawal", "amount": 100, "reference": "X"})
