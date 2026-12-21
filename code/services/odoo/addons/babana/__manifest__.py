{
    'name': 'Babana',
    'version': '18.0.1.2.0',
    'category': 'Babana',
    'summary': "Domaine métier de l'application de moto-taxi babana.cm",
    'description': """
Modèle de domaine, règles métier, contrôleurs exposés au mobile, back-office.
Voir amoa/01-architecture.md (décisions D1-D22) et amoa/03-decoupage-taches.md (découpage) à la
racine du dépôt pour le contexte complet.
""",
    'author': 'babana.cm',
    'license': 'LGPL-3',
    'depends': ['base', 'mail', 'hr', 'account'],
    'data': [
        'security/babana_groups.xml',
        'security/ir.model.access.csv',
        'security/babana_record_rules.xml',
        'data/babana_ride_sequence.xml',
        'data/cron.xml',
        'data/driver_priority.xml',
        'views/babana_motorcycle_views.xml',
        'views/babana_motorcycle_report_views.xml',
        'views/babana_faq_views.xml',
        'views/babana_ride_report_views.xml',
        'data/babana_faq_data.xml',
        'data/babana_faq_english.xml',
        'views/babana_training_card_views.xml',
        'data/babana_training_card_data.xml',
        'views/babana_driver_views.xml',
        'views/babana_referral_views.xml',
        'views/babana_driver_wallet_request_views.xml',
        'views/babana_driver_audio_recording_views.xml',
        'views/babana_driver_selfie_views.xml',
        'views/babana_assignment_views.xml',
        'data/fare_rule_default.xml',
        'views/babana_fare_rule_views.xml',
        'data/babana_zone_default.xml',
        'views/babana_zone_views.xml',
        'views/babana_incident_views.xml',
        'views/babana_ride_views.xml',
        'views/babana_rating_views.xml',
        'views/babana_audit_log_views.xml',
        'views/res_config_settings_views.xml',
        'report/babana_invoice_template.xml',
    ],
    'installable': True,
    'application': True,
    'auto_install': False,
    # D52 : remplit babana_public_id ligne par ligne sur res_users (table déjà peuplée) AVANT
    # que _add_sql_constraints ne pose unique(babana_public_id). Voir __init__.py.
    'pre_init_hook': '_pre_init_backfill_unique_defaults',
    # Un seul post_init_hook possible (Odoo appelle `getattr(py_module, post_init)(env)`, pas
    # une liste) : _post_init_hook enchaîne D43 (mot de passe administrateur) puis D53 (charge
    # generic_coa et pose les comptes de remise de caisse APRÈS le ménage que `account` fait en
    # fin de chargement, puis impose la devise XAF). Voir __init__.py et code/docs/odoo-pitfalls.md.
    'post_init_hook': '_post_init_hook',
}
