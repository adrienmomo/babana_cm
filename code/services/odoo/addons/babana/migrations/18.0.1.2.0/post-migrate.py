# 20 décembre (TRUSTED-CONTACTS) : le contact d'urgence du client n'est plus une colonne de
# res.partner mais le premier de ses contacts de confiance (babana.trusted.contact). Odoo garde la
# colonne d'un champ devenu calculé : son contenu est recopié en premier contact -- pour les clients
# qui n'en ont pas encore --, puis la colonne est supprimée.
import logging

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    cr.execute(
        "SELECT 1 FROM information_schema.columns WHERE table_name = 'res_partner' AND column_name = 'babana_emergency_contact'"
    )
    if not cr.fetchone():
        return
    cr.execute(
        """
        INSERT INTO babana_trusted_contact (partner_id, name, phone, sequence, create_uid, write_uid, create_date, write_date)
        SELECT p.id, 'Contact d''urgence', p.babana_emergency_contact, 0, 1, 1, now() at time zone 'UTC', now() at time zone 'UTC'
          FROM res_partner p
         WHERE COALESCE(p.babana_emergency_contact, '') <> ''
           AND NOT EXISTS (SELECT 1 FROM babana_trusted_contact c WHERE c.partner_id = p.id)
        """
    )
    _logger.info("contacts d'urgence recopiés en contacts de confiance : %s", cr.rowcount)
    cr.execute("ALTER TABLE res_partner DROP COLUMN babana_emergency_contact")
