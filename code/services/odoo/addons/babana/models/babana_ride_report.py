# Problème signalé sur une course passée (RIDE-REPORT, 20 décembre), depuis « Mes courses » des deux
# apps : objet oublié ou trouvé, prix contesté, comportement, paiement, autre. L'agence le traite
# dans le back-office (Courses > Signalements) ; rien n'est écrit sur la course elle-même
# (invariant 2 : seules ses transitions la modifient).
from __future__ import annotations

from odoo import api, fields, models

CLIENT_KINDS = [
    ("lost_item", "Objet oublié"),
    ("price", "Prix contesté"),
    ("driver_behaviour", "Comportement du chauffeur"),
    ("route", "Trajet ou détour"),
    # HELMET (20 décembre) : chaque moto porte un casque passager ; le client le confirme au départ,
    # un « non » arrive ici. Une fois par course.
    ("no_helmet", "Pas de casque passager"),
    ("other", "Autre"),
]
ONCE_PER_RIDE_KINDS = {"no_helmet"}
DRIVER_KINDS = [
    ("found_item", "Objet trouvé"),
    ("client_behaviour", "Comportement du client"),
    ("payment", "Paiement non reçu"),
    ("other", "Autre"),
]
KINDS_BY_ROLE = {"client": dict(CLIENT_KINDS), "driver": dict(DRIVER_KINDS)}
ALL_KINDS = list(dict(CLIENT_KINDS + DRIVER_KINDS).items())

NOTE_MAX_LENGTH = 1000


class BabanaRideReport(models.Model):
    _name = "babana.ride.report"
    _inherit = ["mail.thread"]
    _description = "Problème signalé sur une course"
    _order = "create_date desc, id desc"
    _rec_name = "ride_id"

    ride_id = fields.Many2one("babana.ride", string="Course", required=True, index=True, ondelete="restrict", readonly=True)
    reporter_id = fields.Many2one("res.users", string="Signalé par", required=True, ondelete="restrict", readonly=True)
    reporter_role = fields.Selection([("client", "Passager"), ("driver", "Chauffeur")], string="Rôle", required=True, readonly=True)
    kind = fields.Selection(ALL_KINDS, string="Problème", required=True, readonly=True)
    note = fields.Text(string="Précisions", readonly=True)
    status = fields.Selection(
        [("open", "Ouvert"), ("in_progress", "Pris en charge"), ("resolved", "Résolu")],
        string="Statut",
        default="open",
        required=True,
        index=True,
        tracking=True,
    )
    handled_by_id = fields.Many2one("res.users", string="Pris en charge par", readonly=True)
    resolution_notes = fields.Text(string="Suite donnée")

    @api.model
    def _babana_report(self, *, ride, user, role, kind, note=None):
        if kind not in KINDS_BY_ROLE[role]:
            raise ValueError(kind)
        if kind in ONCE_PER_RIDE_KINDS:
            existing = self.sudo().search([("ride_id", "=", ride.id), ("reporter_id", "=", user.id), ("kind", "=", kind)], limit=1)
            if existing:
                return existing
        return self.sudo().create(
            {
                "ride_id": ride.id,
                "reporter_id": user.id,
                "reporter_role": role,
                "kind": kind,
                "note": (note or "").strip()[:NOTE_MAX_LENGTH] or False,
            }
        )

    def action_take_charge(self):
        self.write({"status": "in_progress", "handled_by_id": self.env.user.id})

    def action_resolve(self):
        self.write({"status": "resolved", "handled_by_id": self.handled_by_id.id or self.env.user.id})


class BabanaRide(models.Model):
    _inherit = "babana.ride"

    report_ids = fields.One2many("babana.ride.report", "ride_id", string="Signalements")
