# Problème signalé sur la moto par son chauffeur (BIKE-REPORT, 20 décembre), depuis « Ma moto » :
# panne, crevaison, accident, autre. L'entreprise possède les motos (D6) : c'est au gestionnaire de
# flotte d'en être prévenu tout de suite et de décider -- l'état de la moto ne change pas tout seul
# (une crevaison n'est pas une mise en maintenance). « Je ne peux plus rouler » marque l'urgence ;
# le chauffeur passe lui-même hors ligne depuis l'app.
from __future__ import annotations

from odoo import api, fields, models
from odoo.exceptions import UserError

REPORT_KINDS = [
    ("breakdown", "Panne"),
    ("flat_tyre", "Crevaison"),
    ("accident", "Accident"),
    ("other", "Autre"),
]

REPORT_STATUSES = [
    ("open", "Ouvert"),
    ("in_progress", "Pris en charge"),
    ("resolved", "Résolu"),
]

NOTE_MAX_LENGTH = 500


class BabanaMotorcycleReport(models.Model):
    _name = "babana.motorcycle.report"
    _inherit = ["mail.thread"]
    _description = "Problème signalé sur une moto"
    _order = "create_date desc, id desc"
    _rec_name = "motorcycle_id"

    motorcycle_id = fields.Many2one("babana.motorcycle", string="Moto", required=True, index=True, ondelete="restrict", readonly=True)
    driver_id = fields.Many2one("babana.driver", string="Chauffeur", required=True, index=True, ondelete="restrict", readonly=True)
    kind = fields.Selection(REPORT_KINDS, string="Problème", required=True, readonly=True)
    note = fields.Text(string="Précisions du chauffeur", readonly=True)
    cannot_ride = fields.Boolean(string="Ne peut plus rouler", readonly=True)
    status = fields.Selection(REPORT_STATUSES, string="Statut", default="open", required=True, index=True, tracking=True)
    handled_by_id = fields.Many2one("res.users", string="Pris en charge par", readonly=True)
    resolution_notes = fields.Text(string="Suite donnée")

    @api.model
    def _babana_report(self, *, driver, kind, note=None, cannot_ride=False):
        """Signalement du chauffeur sur la moto qui lui est affectée -- jamais une autre."""
        if not driver.motorcycle_id:
            raise UserError("Aucune moto ne vous est affectée.")
        if kind not in dict(REPORT_KINDS):
            raise ValueError(kind)
        report = self.sudo().create(
            {
                "motorcycle_id": driver.motorcycle_id.id,
                "driver_id": driver.id,
                "kind": kind,
                "note": (note or "").strip()[:NOTE_MAX_LENGTH] or False,
                "cannot_ride": bool(cannot_ride),
            }
        )
        label = dict(REPORT_KINDS)[kind]
        driver.motorcycle_id.sudo().message_post(
            body=f"{label} signalé(e) par {driver.display_name}" + (" -- ne peut plus rouler." if cannot_ride else ".")
        )
        return report

    def action_take_charge(self):
        self.write({"status": "in_progress", "handled_by_id": self.env.user.id})

    def action_resolve(self):
        self.write({"status": "resolved", "handled_by_id": self.handled_by_id.id or self.env.user.id})


class BabanaMotorcycle(models.Model):
    _inherit = "babana.motorcycle"

    report_ids = fields.One2many("babana.motorcycle.report", "motorcycle_id", string="Problèmes signalés")
