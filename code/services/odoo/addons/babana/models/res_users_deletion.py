# Suppression de compte (ACCOUNT-DELETION, 20 décembre) -- exigée par Google Play pour tout compte
# créé dans l'app. Ce que la page publique https://babana.dev/suppression-compte promet :
#
#   supprimés : profil, numéro de téléphone, nom, photos et documents, selfies, jetons de
#               notification, tracés GPS détaillés des courses ;
#   gardés    : courses et paiements (comptabilité, fiscalité), et ce qui touche un incident ou un
#               litige ouvert, pour les durées de la politique de confidentialité.
#
# Le compte n'est pas effacé mais anonymisé : les courses (`babana.ride.client_id`, `ondelete=
# restrict`) et le journal de caisse le référencent, et doivent rester lisibles. Il est archivé,
# ses jetons révoqués : plus aucune session ne s'ouvre ni ne se rafraîchit, et le numéro, libéré,
# peut ouvrir un compte neuf.
#
# Client : immédiat, depuis l'app. Chauffeur : une demande, traitée par l'agence
# (`babana.driver.action_babana_delete_account`) -- une moto, un solde ou une course peuvent
# encore lui être rattachés.
from __future__ import annotations

import logging
import uuid

from odoo import fields, models
from odoo.exceptions import UserError

from ..services import storage
from .babana_ride import CLIENT_ACTIVE_STATES, DRIVER_ACTIVE_STATES

_logger = logging.getLogger(__name__)

DELETED_ACCOUNT_NAME = "Compte supprimé"


class AccountHasActiveRide(UserError):
    """Une course en cours (ou en attente d'un chauffeur) : la terminer ou l'annuler d'abord."""


class ResUsersDeletion(models.Model):
    _inherit = "res.users"

    def _babana_active_ride_count(self) -> int:
        self.ensure_one()
        Ride = self.env["babana.ride"].sudo()
        if self._babana_role() == "driver":
            driver = self._babana_driver()
            return Ride.search_count([("driver_id", "=", driver.id), ("state", "in", DRIVER_ACTIVE_STATES)])
        return Ride.search_count([("client_id", "=", self.partner_id.id), ("state", "in", CLIENT_ACTIVE_STATES)])

    def _babana_delete_account(self, *, actor=None, reason="app"):
        """Anonymise et archive ce compte, efface ce que la page de suppression promet d'effacer.
        Les gardes propres au chauffeur (moto, solde) sont dans `babana.driver` : cette méthode
        ne vérifie que la course en cours, commune aux deux rôles."""
        self.ensure_one()
        user = self.sudo()
        if user._babana_active_ride_count():
            raise AccountHasActiveRide(
                "Une course est en cours : terminez-la ou annulez-la avant de supprimer le compte."
            )
        partner = user.partner_id
        driver = user._babana_driver()
        storage_keys = []

        before = {"name": partner.name, "role": user._babana_role()}

        if driver:
            documents = self.env["babana.driver.document"].sudo().search([("driver_id", "=", driver.id)])
            selfies = self.env["babana.driver.selfie"].sudo().search([("driver_id", "=", driver.id)])
            storage_keys += documents.mapped("storage_key") + selfies.mapped("storage_key")
            documents.unlink()
            selfies.unlink()
            rides = self.env["babana.ride"].sudo().search([("driver_id", "=", driver.id)])
        else:
            rides = self.env["babana.ride"].sudo().search([("client_id", "=", partner.id)])
        if rides:
            self.env["babana.ride.track"].sudo().search([("ride_id", "in", rides.ids)]).unlink()

        # Adresses enregistrées (FAVORITE-PLACES) : des lieux de vie, effacés avec le compte.
        self.env["babana.client.place"].sudo().search([("partner_id", "=", partner.id)]).unlink()
        self.env["babana.trusted.contact"].sudo().search([("partner_id", "=", partner.id)]).unlink()

        if partner.babana_photo_key:
            storage_keys.append(partner.babana_photo_key)
        partner.write(
            {
                "name": DELETED_ACCOUNT_NAME,
                "email": False,
                "phone": False,
                "mobile": False,
                "image_1920": False,
                "babana_phone": False,
                "babana_phone_verified": False,
                "babana_phone_verified_at": False,
                "babana_google_sub": False,
                "babana_photo_key": False,
                "babana_emergency_contact": False,
            }
        )
        self.env["babana.device.token"].sudo().with_context(active_test=False).search([("user_id", "=", user.id)]).unlink()
        self.env["babana.token"]._revoke_all_for_user(user)
        user.write(
            {
                "login": f"deleted:{user.id}:{uuid.uuid4().hex}",
                "google_sub": False,
                "babana_public_id": str(uuid.uuid4()),
                "active": False,
            }
        )
        self.env["babana.audit.log"]._babana_record(
            event="account_deleted",
            model_name="res.users",
            res_id=user.id,
            actor=actor or user,
            before=before,
            after={"name": DELETED_ACCOUNT_NAME},
            reason=reason,
        )

        # Les fichiers partent après le commit : une transaction annulée garde ses références.
        keys = [key for key in storage_keys if key]
        if keys:
            def _delete_files():
                for key in keys:
                    try:
                        storage.delete(key)
                    except Exception:  # noqa: BLE001 -- un fichier restant ne rouvre pas le compte
                        _logger.exception("suppression de compte : fichier %s non supprimé", key)

            self.env.cr.postcommit.add(_delete_files)
        return True
