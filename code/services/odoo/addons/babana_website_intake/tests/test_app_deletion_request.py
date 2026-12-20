# Une demande de suppression faite dans Babana Pro (20 décembre) arrive dans la file des demandes
# du site, liée au dossier ; « Supprimer le compte » y agit avec les gardes du dossier.
from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestAppDeletionRequest(TransactionCase):
    def _driver(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="driver")
        driver = user._babana_driver()
        employee = self.env["hr.employee"].sudo().create({"name": "Chauffeur File"})
        driver.sudo().write({"employee_id": employee.id, "state": "approved"})
        return driver

    def test_an_app_request_lands_in_the_queue_once_linked_to_the_driver(self):
        driver = self._driver("+237690003101")

        driver._babana_request_deletion()
        driver._babana_request_deletion()

        requests = self.env["babana.account.deletion"].sudo().search([("driver_id", "=", driver.id)])
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests.app, "driver")
        self.assertEqual(requests.source, "app")
        self.assertEqual(requests.phone, "+237690003101")
        self.assertTrue(requests.identity_verified)
        self.assertEqual(requests.state, "new")

    def test_deleting_from_the_queue_applies_the_driver_guards_then_closes_the_request(self):
        driver = self._driver("+237690003102")
        driver._babana_request_deletion()
        request = self.env["babana.account.deletion"].sudo().search([("driver_id", "=", driver.id)])
        motorcycle = self.env["babana.motorcycle"].sudo().create({"license_plate": "LT-9902-DL"})
        motorcycle.write({"driver_id": driver.id})

        with self.assertRaises(UserError):
            request.action_delete_driver_account()
        self.assertEqual(request.state, "new")

        motorcycle.write({"driver_id": False})
        request.action_delete_driver_account()

        self.assertEqual(request.state, "done")
        self.assertTrue(request.decision_notes)
        self.assertTrue(driver.deleted_at)
        self.assertFalse(driver.user_id.active)
