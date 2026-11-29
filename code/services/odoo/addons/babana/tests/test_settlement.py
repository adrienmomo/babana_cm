# Tests d'action_settle au niveau du modèle (L4-05) : ce que la couche HTTP (POST /rides/{id}/
# settle, testée dans test_ride_controller.py aux côtés du reste du cycle de vie) ne peut pas
# prouver facilement -- l'atomicité des effets. Pas besoin du vrai service temps réel ni de
# mock-google-identity ici : action_settle() s'appelle directement, comme
# test_ride_state_machine.py le fait déjà pour les autres transitions.
#
# 29 novembre : le compte d'encaisse (D8) et son plafond ont été retirés au profit du solde seul.
# L'encaissement ne crée plus de mouvement de compte courant et ne met jamais hors ligne.
from __future__ import annotations

from unittest.mock import patch

from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSettlement(TransactionCase):
    def _make_partner(self, name="Client"):
        return self.env["res.partner"].create({"name": name})

    def _make_driver(self, name="Chauffeur"):
        employee = self.env["hr.employee"].create({"name": name})
        return self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})

    def _ride_ready_to_settle(self, *, final_amount=1200):
        client = self._make_partner()
        driver = self._make_driver()
        ride = self.env["babana.ride"].action_request(
            {
                "client_id": client.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
            }
        )
        ride.action_propose(by_partner=client, driver=driver)
        ride.action_accept(by_driver=driver)
        ride.action_start(by_driver=driver)
        ride.action_complete(by_driver=driver, final_amount=final_amount)
        return ride, driver

    def test_settle_closes_the_ride_with_its_invoice(self):
        ride, driver = self._ride_ready_to_settle(final_amount=1200)

        result = ride.action_settle(by_driver=driver, amount_collected=1200)

        self.assertEqual(result, ride)
        self.assertEqual(ride.state, "settled")
        self.assertTrue(ride.settled_at)
        self.assertTrue(ride.invoice_id)

    def test_the_cash_ledger_no_longer_exists(self):
        # Retiré le 29 novembre : ni compte courant, ni remise, ni écart, ni plafond.
        for model in ("babana.cash.movement", "babana.cash.remittance", "babana.cash.discrepancy"):
            self.assertNotIn(model, self.env.registry)
        for field in ("cash_balance", "cash_limit", "cash_limit_reached"):
            self.assertNotIn(field, self.env["babana.driver"]._fields)

    # --- Critère 4 : le chauffeur ne peut pas saisir un montant différent ---------------------

    def test_settle_with_a_different_amount_is_rejected_and_nothing_happens(self):
        ride, driver = self._ride_ready_to_settle(final_amount=1200)

        with self.assertRaises(UserError):
            ride.action_settle(by_driver=driver, amount_collected=1000)

        self.assertEqual(ride.state, "completed")
        self.assertFalse(ride.invoice_id)

    # --- Critère 2 : l'échec d'un effet annule tous les autres --------------------------------

    def test_settle_is_atomic_if_an_effect_fails_after_the_transition(self):
        ride, driver = self._ride_ready_to_settle(final_amount=1200)
        Referral = type(self.env["babana.referral"])

        # La prime de parrainage est le dernier effet du savepoint, après la transition : son
        # échec doit défaire la transition et la facture.
        with patch.object(Referral, "_babana_reward_on_settle", side_effect=UserError("boom")):
            with self.assertRaises(UserError):
                ride.action_settle(by_driver=driver, amount_collected=1200)

        ride.invalidate_recordset()
        self.assertEqual(ride.state, "completed", "aucun effet ne doit être appliqué si l'un d'eux échoue")
        self.assertFalse(ride.settled_at)
        self.assertFalse(ride.invoice_id)

    # --- Un encaissement ne met jamais hors ligne -----------------------------------------------

    def test_settling_never_takes_the_driver_offline(self):
        # L'ancien paramètre peut rester en base : il n'est plus lu.
        self.env["ir.config_parameter"].sudo().set_param("babana.cash_limit", "100")
        ride, driver = self._ride_ready_to_settle(final_amount=1200)
        motorcycle = self.env["babana.motorcycle"].create({"license_plate": "LT-9999-ZZ"})
        motorcycle.write({"driver_id": driver.id})
        driver.write({"is_online": True})

        ride.action_settle(by_driver=driver, amount_collected=1200)

        driver.invalidate_recordset()
        self.assertTrue(driver.is_online)

    # --- §3 (amoa/questions/REPONSES-2026-08-19.md) : comparaison monétaire, pas une égalité de
    # flottants ---------------------------------------------------------------------------------

    def test_settle_accepts_an_amount_equal_at_currency_precision_but_not_as_a_raw_float(self):
        ride, driver = self._ride_ready_to_settle(final_amount=1200)
        # 1200.00000000001 est différent de 1200 par égalité stricte de flottants, mais identique
        # à la précision de la devise (XAF, zéro décimale) -- exactement l'écart qu'un arrondi
        # ailleurs dans le calcul pourrait produire un jour (§3).
        ride.action_settle(by_driver=driver, amount_collected=1200.00000000001)

        self.assertEqual(ride.state, "settled")
