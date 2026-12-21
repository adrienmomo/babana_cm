# Questions fréquentes de l'aide des apps (HELP, 20 décembre). Rédigées par l'agence dans le
# back-office (Babana > Aide et FAQ), sans nouvelle version des apps ; chacune vise les passagers,
# les chauffeurs, ou les deux.
from odoo import api, fields, models

# Anglais des questions installées avec le module (I18N-EN, 21 décembre). Pas dans
# `babana_faq_data.xml` : ce fichier est `noupdate`, une base déjà installée ne l'aurait jamais reçu.
# `_babana_fill_default_english` le pose à chaque mise à jour du module, seulement dans un champ
# vide -- l'anglais que l'agence a écrit n'est jamais remplacé.
DEFAULT_ENGLISH = {
    "faq_client_order": (
        'How do I book a motorbike?',
        'Tap "Where are you going?", pick your destination on the map or in the list, check the price, then tap "Book". A nearby driver receives the request; you follow their arrival on the map.',
    ),
    "faq_client_price": (
        'How is the price calculated?',
        'The price is given before you book, based on the distance of the trip. It does not depend on the time spent in traffic. The amount shown at the end of the ride is what you pay the driver.',
    ),
    "faq_client_payment": (
        'How do I pay?',
        'You pay the driver in cash on arrival. If you can, have the exact amount ready.',
    ),
    "faq_client_cancel": (
        'Can I cancel a ride?',
        'Yes: tap "Cancel" on the tracking screen and give the reason. Once the driver is on the way to you, only cancel if you have to.',
    ),
    "faq_client_lost": (
        'I forgot something, what should I do?',
        'Open "My rides", choose the ride, then "Report a problem" and "Lost item". The agency contacts the driver and calls you back.',
    ),
    "faq_client_safety": (
        'What should I do if I am in danger during the ride?',
        'Hold the emergency button on the tracking screen: the agency is alerted with your position. You can also share your trip with someone close to you.',
    ),
    "faq_driver_online": (
        'I cannot go online, why?',
        'Open "Troubleshooting" in your profile: each line says what is missing (selfie, location, balance, expired document) and leads to what fixes it.',
    ),
    "faq_driver_balance": (
        'How do I top up my balance?',
        'Come to the agency with the amount in cash: it is credited to your balance straight away. The commission on each ride is taken from this balance.',
    ),
    "faq_driver_selfie": (
        'Why a selfie before riding?',
        'The selfie confirms that you are the one riding the motorbike. It is asked for regularly; take it with your face well lit, without sunglasses.',
    ),
    "faq_driver_priority": (
        'What is priority for?',
        'The higher your priority, the sooner you receive rides. It goes up when you accept and complete rides and with good ratings from passengers; it goes down when an offer expires or when you cancel.',
    ),
    "faq_driver_bike": (
        'My motorbike has a problem, what should I do?',
        'In "My motorbike", tap "Report a problem". If you can no longer ride, tick it: you go offline and the fleet manager contacts you.',
    ),
    "faq_all_account": (
        'How do I delete my account?',
        'Settings › Delete my account. The screen says what is deleted and what is kept for the accounts.',
    ),
}

FAQ_AUDIENCES = [("client", "Passagers"), ("driver", "Chauffeurs"), ("all", "Tous")]


class BabanaFaq(models.Model):
    _name = "babana.faq"
    _description = "Question fréquente de l'aide"
    _order = "sequence, id"
    _rec_name = "question"

    question = fields.Char(string="Question", required=True, translate=True)
    answer = fields.Text(string="Réponse", required=True, translate=True)
    # I18N-EN (21 décembre) : facultatifs ; sans eux, l'app en anglais montre le français.
    question_en = fields.Char(string="Question (anglais)")
    answer_en = fields.Text(string="Réponse (anglais)")
    audience = fields.Selection(FAQ_AUDIENCES, string="Pour", required=True, default="all", index=True)
    sequence = fields.Integer(string="Ordre", default=10)
    active = fields.Boolean(default=True)

    def _babana_for_role(self, role):
        return self.sudo().search([("audience", "in", [role, "all"])])

    def _babana_payload(self, language) -> dict:
        self.ensure_one()
        english = language == "en"
        return {
            "id": self.id,
            "question": (english and self.question_en) or self.question,
            "answer": (english and self.answer_en) or self.answer,
        }

    @api.model
    def _babana_fill_default_english(self):
        for xmlid, (question, answer) in DEFAULT_ENGLISH.items():
            faq = self.env.ref(f"babana.{xmlid}", raise_if_not_found=False)
            if not faq:
                continue
            values = {}
            if not faq.question_en:
                values["question_en"] = question
            if not faq.answer_en:
                values["answer_en"] = answer
            if values:
                faq.sudo().write(values)
