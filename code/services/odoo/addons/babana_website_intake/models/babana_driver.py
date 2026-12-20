from odoo import models


class BabanaDriver(models.Model):
    _inherit = "babana.driver"

    def _babana_on_deletion_requested(self):
        """Demande de suppression faite dans Babana Pro (20 décembre) : rangée dans la même file que
        celles du site, pour que l'agence les traite au même endroit. Le chauffeur était connecté :
        l'identité est celle du compte."""
        super()._babana_on_deletion_requested()
        for driver in self:
            partner = driver.user_id.partner_id
            self.env["babana.account.deletion"].sudo().create(
                {
                    "app": "driver",
                    "source": "app",
                    "driver_id": driver.id,
                    "full_name": driver.display_name,
                    "phone": partner.babana_phone or False,
                    "consent": True,
                    "identity_verified": True,
                    "description": "Demande faite depuis l'application Babana Pro, compte connecté.",
                }
            )
