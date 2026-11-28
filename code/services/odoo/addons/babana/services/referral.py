# Parrainage des clients par les chauffeurs (28 novembre, tâche 127 du tableau de suivi,
# amoa/questions/PARRAINAGE-2026-11-28.md). Ce que le modèle et les contrôleurs partagent : les
# réglages, la forme du code et le libellé du filleul montré au chauffeur.
from __future__ import annotations

import secrets

# Prime créditée sur le solde prépayé du parrain (FCFA) -- réglage, jamais une constante
# (invariant 5). 0 met le programme en pause : un parrainage reste en attente, rien n'est crédité.
REWARD_AMOUNT_PARAM = "babana.referral_reward_amount"
REWARD_AMOUNT_DEFAULT = 500
# Jours, comptés depuis la création du compte client, pendant lesquels un code peut être saisi.
LINK_WINDOW_DAYS_PARAM = "babana.referral_link_window_days"
LINK_WINDOW_DAYS_DEFAULT = 7

# Forme du code : un format, pas un réglage. Six caractères sans les ambigus (0/O, 1/I/L) -- dicté
# au téléphone ou recopié d'un écran sans erreur. 31^6 ≈ 887 millions de codes.
CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
CODE_LENGTH = 6
# Le lien que le QR code porte, sous le domaine principal (servi par le bundle web, D46).
LINK_PATH_PREFIX = "/r/"
# Filleuls listés dans l'app Chauffeur : les plus récents, une constante d'affichage.
APP_LIST_LIMIT = 50


def _int_param(env, name: str, default: int) -> int:
    try:
        value = int(env["ir.config_parameter"].sudo().get_param(name, default))
    except (TypeError, ValueError):
        return default
    return value if value >= 0 else default


def reward_amount(env) -> int:
    return _int_param(env, REWARD_AMOUNT_PARAM, REWARD_AMOUNT_DEFAULT)


def link_window_days(env) -> int:
    return _int_param(env, LINK_WINDOW_DAYS_PARAM, LINK_WINDOW_DAYS_DEFAULT)


def generate_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(raw) -> str | None:
    """Ce que le client a tapé, ramené à la forme stockée : majuscules, sans espaces ni tirets.
    `None` si ce ne peut pas être un code -- la recherche n'est alors même pas tentée."""
    if not isinstance(raw, str):
        return None
    code = "".join(ch for ch in raw.upper() if not ch.isspace() and ch != "-")
    if len(code) != CODE_LENGTH or any(ch not in CODE_ALPHABET for ch in code):
        return None
    return code


def mask_phone(phone: str | None) -> str | None:
    """« +237 6••••••42 » : le chauffeur reconnaît son filleul sans que l'app ne lui livre un
    numéro complet qu'il n'a pas besoin de garder."""
    if not phone:
        return None
    digits = phone.replace(" ", "")
    if len(digits) < 6:
        return "•" * len(digits)
    prefix = "+237 " if digits.startswith("+237") else ""
    local = digits[4:] if prefix else digits
    if len(local) < 4:
        return prefix + "•" * len(local)
    return f"{prefix}{local[0]}{'•' * (len(local) - 3)}{local[-2:]}"
