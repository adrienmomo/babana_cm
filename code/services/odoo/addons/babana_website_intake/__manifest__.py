{
    "name": "Babana — Candidatures et assistance",
    "version": "18.0.1.1.0",
    "category": "Babana",
    "summary": "Traitement des candidatures et des demandes du site vitrine Babana",
    "description": "Collecte et suivi des demandes Babana depuis le site Website.",
    "license": "LGPL-3",
    "depends": ["babana", "website"],
    "data": [
        "security/ir.model.access.csv",
        "views/driver_application.xml",
        "views/support_request.xml",
        "views/account_deletion.xml",
    ],
    "installable": True,
}
