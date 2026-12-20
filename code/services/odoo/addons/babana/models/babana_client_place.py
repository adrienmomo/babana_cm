# Adresses enregistrées du client (FAVORITE-PLACES, 20 décembre) : « Maison », « Travail » et des
# lieux nommés, chacun avec un repère (« portail bleu après la boulangerie ») -- à Douala, l'adresse
# formelle n'existe presque pas, un lieu connu et son repère valent mieux qu'une recherche. Une seule
# « Maison » et un seul « Travail » par client : en enregistrer un nouveau remplace l'ancien. Le
# nombre d'autres lieux est plafonné (`babana.client_places_max`, invariant 5).
from __future__ import annotations

from odoo import api, fields, models
from odoo.exceptions import UserError

PLACES_MAX_PARAM = "babana.client_places_max"
PLACES_MAX_DEFAULT = 10
PLACE_KINDS = [("home", "Maison"), ("work", "Travail"), ("other", "Autre")]
NAME_MAX = 40
LABEL_MAX = 200
LANDMARK_MAX = 200


class PlacesLimitReached(UserError):
    pass


class PlaceNotFound(UserError):
    pass


class BabanaClientPlace(models.Model):
    _name = "babana.client.place"
    _description = "Adresse enregistrée d'un client"
    _order = "partner_id, sequence, id"

    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True, ondelete="cascade")
    kind = fields.Selection(PLACE_KINDS, string="Type", required=True, default="other")
    name = fields.Char(string="Nom", required=True)
    label = fields.Char(string="Lieu", required=True)
    latitude = fields.Float(string="Latitude", required=True, digits=(10, 6))
    longitude = fields.Float(string="Longitude", required=True, digits=(10, 6))
    landmark = fields.Char(string="Repère")
    sequence = fields.Integer(compute="_compute_sequence", store=True)

    @api.depends("kind")
    def _compute_sequence(self):
        order = {"home": 1, "work": 2, "other": 10}
        for place in self:
            place.sequence = order[place.kind]

    @api.model
    def _babana_max_others(self) -> int:
        return int(self.env["ir.config_parameter"].sudo().get_param(PLACES_MAX_PARAM, PLACES_MAX_DEFAULT))

    @api.model
    def _babana_save(self, partner, *, kind, name, label, latitude, longitude, landmark=None, place_id=None):
        """Enregistre un lieu du client. « Maison » et « Travail » remplacent le précédent du même
        type ; un autre lieu au-delà du plafond est refusé. Avec `place_id`, modifie ce lieu (du même
        client, son type ne change pas) -- ni remplacement ni plafond."""
        Place = self.sudo()
        if place_id is not None:
            place = Place.search([("id", "=", place_id), ("partner_id", "=", partner.id)])
            if not place:
                raise PlaceNotFound("Adresse inconnue.")
            values = {
                "label": label.strip()[:LABEL_MAX],
                "latitude": latitude,
                "longitude": longitude,
                "landmark": (landmark or "").strip()[:LANDMARK_MAX] or False,
            }
            if place.kind == "other" and (name or "").strip():
                values["name"] = name.strip()[:NAME_MAX]
            place.write(values)
            return place
        if kind in ("home", "work"):
            Place.search([("partner_id", "=", partner.id), ("kind", "=", kind)]).unlink()
            name = dict(PLACE_KINDS)[kind]
        elif Place.search_count([("partner_id", "=", partner.id), ("kind", "=", "other")]) >= self._babana_max_others():
            raise PlacesLimitReached("Nombre maximal d'adresses atteint.")
        return Place.create(
            {
                "partner_id": partner.id,
                "kind": kind,
                "name": (name or "").strip()[:NAME_MAX],
                "label": label.strip()[:LABEL_MAX],
                "latitude": latitude,
                "longitude": longitude,
                "landmark": (landmark or "").strip()[:LANDMARK_MAX] or False,
            }
        )

    def _babana_payload(self) -> dict:
        self.ensure_one()
        return {
            "id": self.id,
            "kind": self.kind,
            "name": self.name,
            "label": self.label,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "landmark": self.landmark or None,
        }
