# Aide et assistance (HELP, 20 décembre) : les moyens de joindre l'agence, réglés dans
# Paramètres > Babana > Assistance. Vides par défaut : une ligne vide n'apparaît pas dans les apps
# -- jamais un numéro inventé (D43).
PHONE_PARAM = "babana.support_phone"
WHATSAPP_PARAM = "babana.support_whatsapp"
HOURS_PARAM = "babana.support_hours"


def contact(env) -> dict:
    get = env["ir.config_parameter"].sudo().get_param
    return {
        "phone": (get(PHONE_PARAM) or "").strip() or None,
        "whatsapp": (get(WHATSAPP_PARAM) or "").strip() or None,
        "hours": (get(HOURS_PARAM) or "").strip() or None,
    }
