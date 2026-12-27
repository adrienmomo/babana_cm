import { addTranslations } from '@babana/i18n';

/** Traductions anglaises de @babana/ui (I18N-EN) -- clé : le texte français du composant. */
export const EN: Record<string, string> = {
  // Feuilles qu'on baisse (27 décembre)
  'Agrandir le panneau': 'Expand panel',
  'Réduire le panneau': 'Collapse panel',
  // Suppression du compte
  'Votre profil : nom, numéro de téléphone, photo': 'Your profile: name, phone number, photo',
  'Vos documents et vos selfies': 'Your documents and your selfies',
  'Les tracés GPS détaillés de vos courses': 'The detailed GPS tracks of your rides',
  'Vos jetons de notification et vos sessions': 'Your notification tokens and your sessions',
  'Les courses et les paiements, sans votre identité, pour la comptabilité et les impôts':
    'Rides and payments, without your identity, for accounting and taxes',
  "Ce qui touche un incident ou un litige en cours, jusqu'à sa clôture":
    'Anything related to an open incident or dispute, until it is closed',
  'Ce qui est supprimé': 'What is deleted',
  'Ce qui est gardé': 'What is kept',
  Annuler: 'Cancel',
  // Annulation d'une course
  Autre: 'Other',
  'Pourquoi ? (obligatoire)': 'Why? (required)',
  'Pourquoi ? (facultatif)': 'Why? (optional)',
  'Précisez…': 'Tell us more…',
  'Annulation…': 'Cancelling…',
  "Confirmer l'annulation": 'Confirm cancellation',
  'Ne pas annuler': "Don't cancel",
  // Aide
  'Les coordonnées de l’agence ne sont pas encore disponibles.': "The agency's contact details are not available yet.",
  'Joindre l’agence': 'Contact the agency',
  'Appeler l’agence': 'Call the agency',
  'Écrire sur WhatsApp': 'Message on WhatsApp',
  'Questions fréquentes': 'Frequently asked questions',
  // Connexion
  'Votre numéro de téléphone': 'Your phone number',
  'Envoi…': 'Sending…',
  'Recevoir le code par SMS': 'Get the code by SMS',
  'Code reçu par SMS au {number}': 'Code sent by SMS to {number}',
  'Vérification…': 'Checking…',
  'Se connecter': 'Sign in',
  'Renvoyer le code': 'Send the code again',
  'Changer de numéro': 'Change number',
  // Recherche d'un lieu
  'Recherche indisponible pour l’instant. Désignez le point sur la carte.':
    'Search is unavailable right now. Pick the spot on the map.',
  'Aucun lieu trouvé. Essayez un repère proche, ou désignez le point sur la carte.':
    'No place found. Try a nearby landmark, or pick the spot on the map.',
  // Messages rapides et conversation
  'Envoyer : {label}': 'Send: {label}',
  'Fermer le message': 'Close the message',
  'Impossible de charger la conversation.': 'The conversation could not be loaded.',
  'Envoi non confirmé. Vérifiez votre connexion ou réessayez.': 'Sending not confirmed. Check your connection or try again.',
  'Impossible de charger les anciens messages.': 'Older messages could not be loaded.',
  Client: 'Passenger',
  Chauffeur: 'Driver',
  Retour: 'Back',
  'Conversation de course': 'Ride conversation',
  'Aucun message pour le moment': 'No messages yet',
  'Chargement…': 'Loading…',
  'Messages précédents': 'Earlier messages',
  'Votre interlocuteur écrit…': 'Typing…',
  Actualiser: 'Refresh',
  'Votre message': 'Your message',
  'Votre message…': 'Your message…',
  Envoyer: 'Send',
  'Arrêtez-vous pour écrire.': 'Stop to write.',
  'Conversation en lecture seule': 'Read-only conversation',
  // Signaler un problème
  'Objet oublié': 'Lost item',
  'Prix contesté': 'Disputed price',
  'Comportement du chauffeur': "Driver's behaviour",
  'Trajet ou détour': 'Route or detour',
  'Pas de casque passager': 'No passenger helmet',
  'Autre problème': 'Other problem',
  'Objet trouvé': 'Found item',
  'Comportement du client': "Passenger's behaviour",
  'Paiement non reçu': 'Payment not received',
  'Signalement envoyé': 'Report sent',
  'L’agence l’examine et vous contactera si nécessaire.': 'The agency will look into it and contact you if needed.',
  'Retour à mes courses': 'Back to my rides',
  'Quel est le problème ?': "What's the problem?",
  "Quelques mots (facultatif) : ce qui s'est passé": 'A few words (optional): what happened',
  'Envoyer le signalement': 'Send the report',
  // Paramètres
  développement: 'development',
  'Version de l’application': 'App version',
  'Appui long sur le numéro pour le copier': 'Long-press the number to copy it',
  'La déconnexion a échoué. Réessayez.': 'Signing out failed. Try again.',
  'Se déconnecter': 'Sign out',
  'Se déconnecter de {appName} ?': 'Sign out of {appName}?',
  // Notes
  '{star} sur 5': '{star} out of 5',
  'Pas encore d’avis': 'No reviews yet',
  'Nouveau · {reviews}': 'New · {reviews}',
  '{count} avis': '{count} review||{count} reviews',
  // Apparence
  Téléphone: 'Phone',
  Clair: 'Light',
  Sombre: 'Dark',
  Noir: 'Black',
  Apparence: 'Appearance',
  Langue: 'Language',
};

addTranslations('en', EN);
