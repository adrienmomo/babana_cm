# Le numéro que le chauffeur appelle (13 décembre, maître d'ouvrage : « The driver should have the
# appeler button with the client verified phone number »). Révélé à l'affectation (D42), c'est le
# numéro VÉRIFIÉ du compte (`babana_phone`, posé par l'OTP) -- pas le champ libre `phone` du
# partenaire, vide pour un compte créé par téléphone : le bouton « Appeler » manquait alors.
from __future__ import annotations

from odoo.tests.common import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestClientPhoneForDriver(TransactionCase):
    def _details_for(self, partner):
        employee = self.env["hr.employee"].create({"name": "Chauffeur Appel"})
        driver = self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})
        ride = self.env["babana.ride"].action_request(
            {
                "client_id": partner.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
            }
        )
        ride.action_propose(by_partner=partner, driver=driver)
        return ride._babana_driver_ride_details()

    def test_a_client_signed_up_by_phone_is_called_on_his_verified_number(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001401", role="client")
        self.assertFalse(user.partner_id.phone)

        self.assertEqual(self._details_for(user.partner_id)["clientPhoneNumber"], "+237690001401")

    def test_the_verified_number_wins_over_the_free_phone_field(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001402", role="client")
        user.partner_id.sudo().phone = "+237699999999"

        self.assertEqual(self._details_for(user.partner_id)["clientPhoneNumber"], "+237690001402")

    def test_a_number_nobody_verified_is_never_given_to_the_driver(self):
        partner = self.env["res.partner"].create({"name": "Client sans numéro vérifié", "phone": "+237699999998"})

        self.assertIsNone(self._details_for(partner)["clientPhoneNumber"])
