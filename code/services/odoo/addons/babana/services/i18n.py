# Langue des textes que le serveur compose pour l'utilisateur d'une app (I18N-EN, 20 décembre) :
# notifications push, SMS, motifs qui empêchent un chauffeur de passer en ligne.
#
# Pourquoi pas le mécanisme de traduction d'Odoo (`_()` et un `i18n/en.po`) : nos textes sources
# sont en français, et Odoo 18 ne traduit jamais vers `en_US` -- pour cette langue, `_()` rend le
# texte source tel quel (odoo/tools/translate.py, `_get_translation_source`). La traduction d'un
# source français vers l'anglais n'a donc pas de place dans ce mécanisme. Le back-office, lui,
# reste en français : il s'adresse à l'agence, pas à l'utilisateur d'une app.
#
# Même convention que @babana/i18n côté apps : la clé est le texte français, `{nom}` est remplacé
# par le paramètre du même nom, une traduction absente retombe sur le français.
# `tests/test_i18n.py` vérifie que chaque texte passé à `tr()` sous forme littérale a sa
# traduction.
from __future__ import annotations

LANGUAGES = ("fr", "en")
DEFAULT_LANGUAGE = "fr"

LANGUAGE_SELECTION = [("fr", "Français"), ("en", "English")]

EN = {
    # SMS du code de connexion (controllers/otp.py).
    "Babana : votre code est {code}. Il expire dans {minutes} min. Ne le partagez avec personne.":
        "Babana: your code is {code}. It expires in {minutes} min. Do not share it with anyone.",
    # Notifications au client (babana_ride_state.py).
    "Un chauffeur arrive": "A driver is on the way",
    "Votre course est acceptée : suivez votre chauffeur dans l'app.":
        "Your ride is accepted: follow your driver in the app.",
    "Votre chauffeur est arrivé": "Your driver has arrived",
    "Il vous attend au point de prise en charge.": "They are waiting for you at the pickup point.",
    "Course terminée": "Ride completed",
    "Merci d'avoir voyagé avec Babana. Le détail est dans l'app.":
        "Thank you for riding with Babana. The details are in the app.",
    # Avis au client au démarrage (babana_ride_track.py).
    "Votre trajet est enregistré pour votre sécurité.": "Your trip is recorded for your safety.",
    # Notifications au chauffeur.
    "Arrêt ajouté": "Stop added",
    "Le client a ajouté un arrêt. L'itinéraire est mis à jour.":
        "The passenger added a stop. The route has been updated.",
    "Nouvelle course proposée": "New ride offer",
    "Ouvrez l'application pour répondre.": "Open the app to answer.",
    "Prime de parrainage": "Referral bonus",
    "Un client que vous avez parrainé a fait sa première course : votre prime est sur votre solde.":
        "A passenger you referred took their first ride: your bonus is on your balance.",
    "Recharge effectuée": "Top-up done",
    "Retrait effectué": "Withdrawal done",
    "Votre solde est à jour.": "Your balance is up to date.",
    "Demande refusée": "Request declined",
    "Ouvrez Solde pour voir le motif.": "Open Balance to see the reason.",
    # Messagerie de course : l'expéditeur sans nom, et les messages rapides (controllers/ride_chat.py).
    "Client": "Passenger",
    "Chauffeur": "Driver",
    "J’arrive": "On my way",
    "Je suis devant": "I'm outside",
    "Où êtes-vous ?": "Where are you?",
    "Je suis dans les embouteillages": "I'm stuck in traffic",
    "Attendez-moi, s’il vous plaît": "Please wait for me",
    "Je suis au point de départ": "I'm at the pickup point",
    # Ce qui empêche un chauffeur de passer en ligne (babana_driver.py, `_online_blockers`).
    "Le dossier n'est pas approuvé.": "Your application is not approved.",
    "Aucune moto n'est affectée à ce chauffeur.": "No motorbike is assigned to you.",
    "L'assurance de la moto a expiré.": "The motorbike insurance has expired.",
    "Le permis a expiré.": "Your driving licence has expired.",
    "Votre photo de profil attend sa validation par l'agence.":
        "Your profile photo is waiting for the agency's approval.",
    "Ajoutez votre photo de profil : le client la voit pendant la course.":
        "Add your profile photo: the passenger sees it during the ride.",
    "Votre solde est épuisé : rechargez-le à l'agence.": "Your balance is used up: top it up at the agency.",
    "Prenez un selfie avec votre casque pour passer en ligne.":
        "Take a selfie wearing your helmet to go online.",
    # Le motif est écrit par l'agence, en français : il est repris tel quel.
    "Selfie refusé — {reason}. {message}": "Selfie declined — {reason}. {message}",
}

_CATALOGS = {"en": EN}


def normalize(language) -> str:
    """Une langue connue, le français sinon (valeur absente, ancienne, ou inconnue)."""
    return language if language in LANGUAGES else DEFAULT_LANGUAGE


def tr(language, source: str, **params) -> str:
    """Le texte dans `language`, `{nom}` remplacé par `params['nom']`."""
    text = _CATALOGS.get(normalize(language), {}).get(source, source)
    return text.format(**params) if params else text


def language_of_user(user) -> str:
    """La langue du compte (`res.users`), portée par son partenaire."""
    return normalize(user.sudo().partner_id.babana_language) if user else DEFAULT_LANGUAGE
