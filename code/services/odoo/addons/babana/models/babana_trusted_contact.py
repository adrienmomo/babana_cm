# Contacts de confiance du client (TRUSTED-CONTACTS, 20 décembre) : les proches à qui il envoie le
# lien de suivi de sa course d'un geste (WhatsApp ou SMS depuis son téléphone -- aucun SMS envoyé
# par le serveur, arbitrage du maître d'ouvrage), et dont le premier est le « contact d'urgence »
# recopié sur un incident (L8-04). Nombre plafonné (`babana.trusted_contacts_max`, invariant 5).
from __future__ import annotations

import re

from odoo import api, fields, models
from odoo.exceptions import UserError

TRUSTED_CONTACTS_MAX_PARAM = "babana.trusted_contacts_max"
TRUSTED_CONTACTS_MAX_DEFAULT = 5
NAME_MAX = 40
# Format international (E.164) : un proche peut vivre hors du Cameroun.
PHONE_PATTERN = re.compile(r"^\+[1-9]\d{7,14}$")


class TrustedContactsLimitReached(UserError):
    pass


def normalize_phone(value) -> str | None:
    if not isinstance(value, str):
        return None
    phone = re.sub(r"[\s.()-]", "", value)
    if phone.startswith("00"):
        phone = "+" + phone[2:]
    return phone if PHONE_PATTERN.match(phone) else None


class BabanaTrustedContact(models.Model):
    _name = "babana.trusted.contact"
    _description = "Contact de confiance d'un client"
    _order = "partner_id, sequence, id"

    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True, ondelete="cascade")
    name = fields.Char(string="Nom", required=True)
    phone = fields.Char(string="Téléphone", required=True)
    sequence = fields.Integer(default=10)

    @api.model
    def _babana_max(self) -> int:
        return int(self.env["ir.config_parameter"].sudo().get_param(TRUSTED_CONTACTS_MAX_PARAM, TRUSTED_CONTACTS_MAX_DEFAULT))

    @api.model
    def _babana_add(self, partner, *, name, phone):
        Contact = self.sudo()
        if Contact.search_count([("partner_id", "=", partner.id)]) >= self._babana_max():
            raise TrustedContactsLimitReached("Nombre maximal de contacts atteint.")
        last = Contact.search([("partner_id", "=", partner.id)], order="sequence desc", limit=1)
        return Contact.create(
            {"partner_id": partner.id, "name": name.strip()[:NAME_MAX], "phone": phone, "sequence": (last.sequence or 0) + 1}
        )

    def _babana_payload(self) -> dict:
        self.ensure_one()
        return {"id": self.id, "name": self.name, "phone": self.phone}


class ResPartner(models.Model):
    _inherit = "res.partner"

    babana_trusted_contact_ids = fields.One2many("babana.trusted.contact", "partner_id", string="Contacts de confiance")
    # 20 décembre : le contact d'urgence est le premier contact de confiance -- une seule vérité.
    # Écrire un numéro le pose en premier contact (le back-office et les tests d'incident L8-04
    # continuent de l'écrire) ; écrire vide retire ce premier contact.
    babana_emergency_contact = fields.Char(
        string="Contact d'urgence",
        compute="_compute_babana_emergency_contact",
        inverse="_inverse_babana_emergency_contact",
        help="Premier contact de confiance du client (numéro international). Recopié sur un "
        "incident (L8-04) ; jamais obligatoire.",
    )

    @api.depends("babana_trusted_contact_ids.phone", "babana_trusted_contact_ids.sequence")
    def _compute_babana_emergency_contact(self):
        # sudo() : un superviseur qui ouvre une fiche client ou un incident lit ce numéro sans
        # accès direct au modèle (réservé à l'administrateur, comme les adresses enregistrées).
        for partner in self:
            first = partner.sudo().babana_trusted_contact_ids.sorted(lambda c: (c.sequence, c.id))[:1]
            partner.babana_emergency_contact = first.phone or False

    def _inverse_babana_emergency_contact(self):
        Contact = self.env["babana.trusted.contact"].sudo()
        for partner in self:
            first = partner.sudo().babana_trusted_contact_ids.sorted(lambda c: (c.sequence, c.id))[:1]
            if not partner.babana_emergency_contact:
                first.sudo().unlink()
            elif first:
                first.sudo().write({"phone": partner.babana_emergency_contact})
            else:
                Contact.create({"partner_id": partner.id, "name": "Contact d'urgence", "phone": partner.babana_emergency_contact, "sequence": 0})
