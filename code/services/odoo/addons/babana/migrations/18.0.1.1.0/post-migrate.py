# 29 novembre : retrait de l'encaisse à remettre (D8 -- compte courant, remises, écarts, plafond),
# décision du maître d'ouvrage : le solde prépayé est le seul compte du chauffeur, et les données
# de caisse sont supprimées (« tout supprimer maintenant »).
#
# Odoo retire de lui-même les modèles, vues, règles et droits disparus du code, mais laisse les
# tables en base : on les supprime ici, avec les paramètres qui ne sont plus lus. Les comptes et le
# journal comptables de la remise de caisse restent -- des écritures passées peuvent les citer,
# et un compte mouvementé ne se supprime pas.
import logging

_logger = logging.getLogger(__name__)

_TABLES = (
    "babana_cash_movement_babana_cash_remittance_rel",
    "babana_cash_discrepancy",
    "babana_cash_movement",
    "babana_cash_remittance",
    "babana_cash_dashboard",
)

_PARAMS = (
    "babana.cash_limit",
    "babana.cash_limit_alert_ratio",
    "babana.cash_remittance_cash_account_id",
    "babana.cash_remittance_receivable_account_id",
    "babana.cash_remittance_discrepancy_account_id",
    "babana.cash_remittance_journal_id",
)


def migrate(cr, version):
    for table in _TABLES:
        cr.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
    cr.execute("DELETE FROM ir_config_parameter WHERE key IN %s", (_PARAMS,))
    cr.execute("DELETE FROM ir_sequence WHERE code = 'babana.cash.remittance'")
    _logger.info("babana : encaisse à remettre retirée (tables %s, paramètres de caisse).", ", ".join(_TABLES))
