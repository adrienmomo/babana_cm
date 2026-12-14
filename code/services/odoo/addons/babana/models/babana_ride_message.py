from odoo import fields, models


class BabanaRideMessage(models.Model):
    _name = "babana.ride.message"
    _description = "Message privé de course"
    _order = "id"

    ride_id = fields.Many2one("babana.ride", required=True, index=True, ondelete="cascade")
    sender = fields.Selection([("client", "Client"), ("driver", "Chauffeur")], required=True)
    request_id = fields.Char(required=True, size=36)
    text = fields.Text()
    code = fields.Char()
    read_at = fields.Datetime()

    _sql_constraints = [
        ("request_unique", "unique(ride_id, sender, request_id)", "Ce message existe déjà."),
    ]
