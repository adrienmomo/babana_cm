import { addTranslations } from '@babana/i18n';

/**
 * Traductions anglaises de l'app Chauffeur (I18N-EN) -- clé : le texte français de l'écran. Les
 * textes communs aux deux apps vivent dans @babana/ui et @babana/api-client ; ceux que le Client
 * partage ont ici la même traduction (une traduction différente pour un même texte est refusée
 * au chargement).
 */
export const EN: Record<string, string> = {
  'Course commandée pour un tiers': 'Ride booked for someone else',
  'Appeler le commanditaire': 'Call the person who booked',
  'Appeler le passager': 'Call passenger',
  'Espèces': 'Cash',
  'Charger les coordonnées du passager': 'Load passenger details',
  Autoriser: 'Allow',
  Refuser: 'Deny',
  Connecté: 'Connected',
  'Connexion dégradée — vos actions sont mises en attente':
    'Weak connection — your actions are queued',
  'Hors ligne — vos actions seront envoyées au retour du réseau':
    'Offline — your actions will be sent when the network is back',
  'Position indisponible -- réessayez.': 'Location unavailable -- try again.',
  'Alerte envoyée': 'Alert sent',
  'Alerte en file -- envoi dès que possible':
    'Alert queued -- sent as soon as possible',
  Urgence: 'Emergency',
  "Bouton d'urgence -- maintenir pour alerter":
    'Emergency button -- hold to alert',
  'Nouveau message · Ouvrir': 'New message · Open',
  Fermer: 'Close',
  Position: 'Location',
  'Mon profil': 'My profile',
  'Mes courses': 'My rides',
  'Supprimer mon compte': 'Delete my account',
  'Signaler un problème': 'Report a problem',
  Aide: 'Help',
  Paramètres: 'Settings',
  'La course a été annulée.': 'The ride was cancelled.',
  'Motif : « {reason} »': 'Reason: “{reason}”',
  'Course en cours': 'Ride in progress',
  'Arrivée : {place}': 'Drop-off: {place}',
  'Messages, {count} non lus': 'Messages, {count} unread',
  'Annuler la course': 'Cancel the ride',
  'Annuler la course ?': 'Cancel the ride?',
  'Réessayer maintenant': 'Try again now',
  'Départ : {place}': 'Pickup: {place}',
  "La photo n'a pas pu être envoyée. Réessayez.":
    'The photo could not be sent. Try again.',
  'Changer ma photo': 'Change my photo',
  Réessayer: 'Try again',
  'L’aide n’a pas pu être chargée. Toucher pour réessayer.':
    'Help could not be loaded. Tap to try again.',
  Standard: 'Standard',
  "Le signalement n'a pas pu être envoyé. Vérifiez votre connexion et réessayez.":
    'The report could not be sent. Check your connection and try again.',
  Terminée: 'Completed',
  Annulée: 'Cancelled',
  'Aucune course pour le moment.': 'No rides yet.',
  Départ: 'Pickup',
  Arrivée: 'Drop-off',
  Conversation: 'Conversation',
  'Course terminée': 'Ride completed',
  Général: 'General',
  'Vider le cache de la carte': 'Clear the map cache',
  'Cache vidé': 'Cache cleared',
  'Libère de la place ; la carte se retélécharge au besoin':
    'Frees up space; the map downloads again when needed',
  Informations: 'Information',
  'Politique de confidentialité': 'Privacy policy',
  "Conditions d'utilisation": 'Terms of use',
  Compte: 'Account',
  'La connexion a échoué. Réessayez.': 'Signing in failed. Try again.',
  'Connexion impossible. Vérifiez votre réseau et réessayez.':
    'Cannot connect. Check your network and try again.',
  'Prendre une photo': 'Take a photo',
  Continuer: 'Continue',
  'Enregistrement audio': 'Audio recording',
  "Babana enregistre la conversation pour que la supervision puisse l'écouter en cas de conflit.":
    'Babana records the conversation so that supervisors can listen to it in case of a conflict.',
  Jour: 'Day',
  Semaine: 'Week',
  Mois: 'Month',
  'Auj.': 'Today',
  'Aujourd’hui': 'Today',
  'Cette semaine': 'This week',
  'Semaine du {day}': 'Week of {day}',
  'Ce mois-ci': 'This month',
  Activité: 'Activity',
  'Recette encaissée · {rides}': 'Cash collected · {rides}',
  '{count} course': '{count} ride',
  '{count} courses': '{count} rides',
  'La photo est trop lourde. Reprenez-la.':
    'The photo is too large. Take it again.',
  "Le selfie n'a pas pu être envoyé. Réessayez.":
    'The selfie could not be sent. Try again.',
  'Commandes de courses indisponibles -- ouvrir la liste des problèmes à corriger':
    'Ride requests unavailable -- open the list of problems to fix',
  'Commandes de courses indisponibles': 'Ride requests unavailable',
  'Corrigez les problèmes': 'Fix the problems',
  'Mise à jour…': 'Updating…',
  'En ligne · glisser pour arrêter': 'Online · swipe to stop',
  'Hors ligne · glisser pour démarrer': 'Offline · swipe to start',
  'En ligne -- glisser pour se mettre hors ligne':
    'Online -- swipe to go offline',
  'Hors ligne -- glisser pour se mettre en ligne':
    'Offline -- swipe to go online',
  'Envoi du selfie…': 'Sending the selfie…',
  'Prendre mon selfie': 'Take my selfie',
  'Recharger mon solde': 'Top up my balance',
  'La mise à jour a échoué. Réessayez.': 'The update failed. Try again.',
  'Appeler le client': 'Call the passenger',
  Courses: 'Rides',
  Note: 'Rating',
  Nouveau: 'New',
  'Priorité : {total} sur {max} points':
    'Priority: {total} out of {max} points',
  '{label} · verrouillé': '{label} · locked',
  'Recentrer la carte sur ma position': 'Recentre the map on my location',
  'Dernier enregistrement envoyé à Babana': 'Last recording sent to Babana',
  'Dernier enregistrement en attente du réseau':
    'Last recording waiting for the network',
  'Micro refusé : autorisez-le dans les réglages du téléphone':
    'Microphone denied: allow it in the phone settings',
  "L'enregistrement n'a pas pu se faire": 'The recording could not be made',
  'Centre de sécurité -- enregistrement en cours':
    'Safety centre -- recording in progress',
  'Centre de sécurité': 'Safety centre',
  'Appeler le {number}': 'Call {number}',
  'Contactez la police': 'Contact the police',
  "Arrêter l'enregistrement · {duration}": 'Stop recording · {duration}',
  Conflit: 'Conflict',
  "L'audio part à Babana dès l'arrêt":
    'The audio goes to Babana as soon as you stop',
  "Lancer l'enregistrement audio": 'Start the audio recording',
  'Alerter Babana': 'Alert Babana',
  'Maintenez le bouton : la supervision reçoit votre position':
    'Hold the button: supervisors receive your location',
  'Glissez vers la droite pour confirmer': 'Swipe right to confirm',
  '{count} commande': '{count} request',
  '{count} commandes': '{count} requests',
  'Partage de position': 'Location sharing',
  'Indique quand {appName} a envoyé votre position pour la dernière fois, pendant que vous êtes en ligne':
    'Shows when {appName} last sent your location while you are online',
  'En ligne — position pas encore envoyée.': 'Online — location not sent yet.',
  'Dernière position envoyée à l’instant.': 'Last location sent just now.',
  'Dernière position envoyée il y a 1 minute.':
    'Last location sent 1 minute ago.',
  'Dernière position envoyée il y a {minutes} minutes.':
    'Last location sent {minutes} minutes ago.',
  '{appName} a besoin de votre position pour vous proposer des courses.':
    '{appName} needs your location to offer you rides.',
  'Position en arrière-plan': 'Background location',
  "{appName} collecte votre position pour vous proposer les courses proches et permettre au client de suivre votre arrivée, y compris lorsque l'application est fermée ou en arrière-plan, tant que vous êtes en ligne.":
    '{appName} collects your location to offer you nearby rides and let the passenger follow your arrival, including when the app is closed or in the background, as long as you are online.',
  'Ma caisse': 'My cash',
  'Ma priorité': 'My priority',
  'Parrainer un client': 'Refer a passenger',
  'Courses acceptées': 'Accepted rides',
  'Note des clients': 'Passenger rating',
  'Course directe': 'Direct ride',
  Argent: 'Money',
  'Résolution de problèmes': 'Troubleshooting',
  'Mes documents': 'My documents',
  'Ma moto': 'My motorbike',
  'Activer la localisation': 'Turn on location',
  'La localisation du téléphone est coupée : aucune course ne peut vous être proposée.':
    "The phone's location is off: no ride can be offered to you.",
  "Autoriser l'accès à la position": 'Allow access to location',
  'Votre position sert à vous proposer les clients les plus proches.':
    'Your location is used to offer you the nearest passengers.',
  'Autoriser la position en arrière-plan': 'Allow background location',
  "{appName} collecte votre position pour vous proposer les courses proches et permettre au client de suivre votre arrivée, y compris lorsque l'application est fermée ou en arrière-plan, tant que vous êtes en ligne. Choisissez « Toujours autoriser ».":
    '{appName} collects your location to offer you nearby rides and let the passenger follow your arrival, including when the app is closed or in the background, as long as you are online. Choose “Allow all the time”.',
  'Ma photo de profil': 'My profile photo',
  'Renouveler mon permis': 'Renew my licence',
  "Renouveler l'assurance de la moto": 'Renew the motorbike insurance',
  'Obtenir une moto': 'Get a motorbike',
  'Faire approuver mon dossier': 'Get my application approved',
  'Action requise': 'Action required',
  Fort: 'Loud',
  Moyen: 'Medium',
  Faible: 'Quiet',
  'Proposition de course': 'Ride offer',
  'Alerte à la réception d’une nouvelle proposition de course':
    'Alert when a new ride offer arrives',
  'Proposition de course (app ouverte)': 'Ride offer (app open)',
  'Bandeau discret à la réception d’une proposition quand l’app est déjà à l’écran':
    'Discreet banner when an offer arrives while the app is on screen',
  'Nouvelle proposition de course': 'New ride offer',
  'Une course vous est proposée -- ouvrez l’app pour répondre.':
    'A ride is offered to you -- open the app to answer.',
  fait: 'done',
  'sur place': 'here',
  prochain: 'next',
  'Le client a annulé la course.': 'The passenger cancelled the ride.',
  'Hors connexion — « Sur place » non enregistré. Réessayez dès que le réseau revient.':
    'Offline — “Arrived” not recorded. Try again as soon as the network is back.',
  'Hors connexion — réessayez dès que le réseau revient.':
    'Offline — try again as soon as the network is back.',
  'Impossible de démarrer la course. Réessayez.':
    'The ride could not be started. Try again.',
  'Impossible de terminer la course. Réessayez.':
    'The ride could not be finished. Try again.',
  'En route vers le client': 'On the way to the passenger',
  'Sur place': 'Arrived',
  'Client : {name}': 'Passenger: {name}',
  'En attente du client · {duration}': 'Waiting for the passenger · {duration}',
  'Attendre encore': 'Keep waiting',
  'Confirmer : le client est absent, annuler la course':
    'Confirm: the passenger is not here, cancel the ride',
  'Confirmer : client absent': 'Confirm: passenger not here',
  'Client absent': 'Passenger not here',
  'Arrêt {number} · {label}': 'Stop {number} · {label}',
  'sans repère': 'no landmark',
  Repartir: 'Leave',
  'Je repars de cet arrêt': "I'm leaving this stop",
  'Arrivé à l’arrêt': 'Arrived at the stop',
  'Arrêt client': 'Passenger stop',
  'Repère : « {note} »': 'Landmark: “{note}”',
  'Ouvrir la conversation avec le client':
    'Open the conversation with the passenger',
  Message: 'Message',
  'Interrompre la course ?': 'Stop the ride?',
  'Je suis sur place': "I've arrived",
  'Démarrage…': 'Starting…',
  'Commencer la course': 'Start the ride',
  'Fin de course en attente — elle sera confirmée automatiquement au retour du réseau.':
    'End of ride pending — it will be confirmed automatically when the network is back.',
  'Fin de course…': 'Ending the ride…',
  'Terminer la course': 'End the ride',
  'Cette course n’est plus à prendre.': 'This ride is no longer available.',
  'Cette course a été attribuée -- votre acceptation est arrivée trop tard.':
    'This ride was assigned -- your acceptance arrived too late.',
  'Le délai de réponse est dépassé.': 'The time to answer is over.',
  'Nouvelle proposition': 'New offer',
  'Course : {distance}': 'Ride: {distance}',
  'Distance jusqu’au client indisponible':
    'Distance to the passenger unavailable',
  '≈ {distance} pour rejoindre le client':
    '≈ {distance} to reach the passenger',
  'Vérification de la proposition…': 'Checking the offer…',
  'Vérification de la proposition… — hors connexion':
    'Checking the offer… — offline',
  'Hors connexion — impossible de répondre maintenant. Réessayez dès que la connexion revient.':
    'Offline — you cannot answer now. Try again as soon as the connection is back.',
  'Envoi de votre acceptation…': 'Sending your acceptance…',
  'Accepter la course': 'Accept the ride',
  'Accepter la proposition': 'Accept the offer',
  'Client injoignable': 'Passenger unreachable',
  'Panne de moto': 'Motorbike breakdown',
  'Problème de sécurité': 'Safety problem',
  'Le client a changé d’avis': 'The passenger changed their mind',
  Accident: 'Accident',
  'Agression / insécurité': 'Assault / unsafe',
  'Le client a ajouté un arrêt. L’itinéraire est mis à jour.':
    'The passenger added a stop. The route has been updated.',
  'Ajouter ma photo': 'Add my photo',
  "Nouvelle photo envoyée : vos clients la verront quand l'agence l'aura validée.":
    'New photo sent: your passengers will see it once the agency approves it.',
  '✓ Compte chauffeur validé': '✓ Driver account approved',
  Aucune: 'None',
  'Tout est en ordre': 'Everything is in order',
  Priorité: 'Priority',
  'Impossible de charger votre caisse pour le moment.':
    'Your cash could not be loaded right now.',
  'Recette encaissée aujourd’hui': 'Cash collected today',
  'Courses de la période': 'Rides in this period',
  'Liste indisponible pour le moment. Toucher pour réessayer.':
    'List unavailable right now. Tap to try again.',
  'Aucune course réglée sur cette période.': 'No paid rides in this period.',
  'Seules les courses les plus récentes de la période sont affichées.':
    'Only the most recent rides of the period are shown.',
  'Une course est en cours : terminez-la avant de demander la suppression.':
    'A ride is in progress: finish it before asking for deletion.',
  "La demande n'a pas pu être envoyée. Vérifiez votre connexion et réessayez.":
    'The request could not be sent. Check your connection and try again.',
  'Demande envoyée': 'Request sent',
  'Vous avez demandé la suppression de votre compte le {date}.':
    'You asked for your account to be deleted on {date}.',
  'L’agence vous contactera pour récupérer la moto et solder votre compte, puis le supprimera. D’ici là, votre compte reste actif.':
    'The agency will contact you to collect the motorbike and settle your account, then delete it. Until then, your account stays active.',
  'Votre demande part à l’agence : elle récupère la moto, solde votre compte, puis le supprime. D’ici là, votre compte reste actif.':
    'Your request goes to the agency: it collects the motorbike, settles your account, then deletes it. Until then, your account stays active.',
  'Demander la suppression': 'Ask for deletion',
  'Demander la suppression de votre compte ?':
    'Ask for your account to be deleted?',
  'Une fois votre compte supprimé par l’agence, vous ne pourrez plus vous connecter à Babana Pro avec ce compte.':
    'Once the agency deletes your account, you will no longer be able to sign in to Babana Pro with it.',
  'Envoyer la demande': 'Send the request',
  'Une course ou une proposition est déjà en cours.':
    'A ride or an offer is already in progress.',
  'Pas de réseau. La course directe a besoin d’une connexion pour obtenir le prix.':
    'No network. A direct ride needs a connection to get the price.',
  'Position introuvable : vérifiez que le GPS est activé.':
    'Location not found: check that GPS is on.',
  'Le prix a été recalculé : montrez-le au client avant de confirmer.':
    'The price was recalculated: show it to the passenger before confirming.',
  'Où va le client ?': 'Where is the passenger going?',
  'Changer la destination': 'Change the destination',
  'Destination ici': 'Destination here',
  '+ Arrêt ici': '+ Stop here',
  DESTINATION: 'DESTINATION',
  'Retirer l’arrêt {number}': 'Remove stop {number}',
  'Destination · {place}': 'Destination · {place}',
  'Glissez la carte jusqu’à la destination du client':
    "Drag the map to the passenger's destination",
  'Prix fixe': 'Fixed price',
  'à montrer au client': 'show it to the passenger',
  'NOM DU CLIENT': 'PASSENGER NAME',
  'Nom du client': 'Passenger name',
  'Création…': 'Creating…',
  'Glisser pour prendre le client': 'Swipe to pick up the passenger',
  'Confirmer la course directe': 'Confirm the direct ride',
  '{count} arrêt': '{count} stop',
  '{count} arrêts': '{count} stops',
  "Commandes indisponibles -- voir ce qu'il faut corriger":
    'Requests unavailable -- see what to fix',
  'Commandes indisponibles': 'Requests unavailable',
  'Connexion au service établie': 'Connected to the service',
  'Connexion en cours…': 'Connecting…',
  'Hors connexion': 'Offline',
  'Position imprécise · ± {accuracy}': 'Imprecise location · ± {accuracy}',
  'Solde : {amount}': 'Balance: {amount}',
  Solde: 'Balance',
  "Course directe indisponible -- voir ce qu'il faut corriger":
    'Direct ride unavailable -- see what to fix',
  "Course directe : prendre un client sans l'application":
    'Direct ride: take a passenger without the app',
  'Montant masqué': 'Amount hidden',
  'Recharger, retirer, historique': 'Top up, withdraw, history',
  'Recette encaissée': 'Cash collected',
  'Dernières commandes': 'Latest requests',
  'Données indisponibles pour le moment. Toucher pour réessayer.':
    'Data unavailable right now. Tap to try again.',
  Panne: 'Breakdown',
  Crevaison: 'Flat tyre',
  Envoyé: 'Sent',
  'Pris en charge': 'Being handled',
  Résolu: 'Resolved',
  Disponible: 'Available',
  'En service': 'In service',
  'En maintenance': 'In maintenance',
  Retirée: 'Retired',
  Premium: 'Premium',
  Valide: 'Valid',
  'Expire bientôt': 'Expires soon',
  Expirée: 'Expired',
  'Non renseignée': 'Not provided',
  'Informations indisponibles pour le moment. Toucher pour réessayer.':
    'Information unavailable right now. Tap to try again.',
  'Aucune moto ne vous est affectée': 'No motorbike is assigned to you',
  'Contactez l’agence pour qu’une moto vous soit attribuée.':
    'Contact the agency to be assigned a motorbike.',
  Assurance: 'Insurance',
  État: 'Status',
  Assureur: 'Insurer',
  'Expire le': 'Expires on',
  'Derniers signalements': 'Latest reports',
  'Documents indisponibles pour le moment. Toucher pour réessayer.':
    'Documents unavailable right now. Tap to try again.',
  '{status} · expire le {date}': '{status} · expires on {date}',
  'À compléter': 'To complete',
  'En vérification': 'Being checked',
  'Vous pouvez passer en ligne depuis la carte.':
    'You can go online from the map.',
  'Retour à la carte': 'Back to the map',
  'Une action est nécessaire avant de recevoir des courses.':
    'One action is needed before you can receive rides.',
  '{count} actions sont nécessaires avant de recevoir des courses.':
    '{count} actions are needed before you can receive rides.',
  'Un instant…': 'One moment…',
  "Votre priorité n'est pas disponible pour le moment.":
    'Your priority is not available right now.',
  'Une proposition laissée sans réponse ou une course acceptée puis annulée fait perdre des points. Chaque course terminée en rend.':
    'An offer left unanswered, or a ride accepted then cancelled, loses points. Every completed ride gives some back.',
  'Une bonne note moyenne de vos clients vous rapporte des points.':
    'A good average rating from your passengers earns you points.',
  'Nouveau chauffeur': 'New driver',
  'Période de bienvenue terminée : ces points sont verrouillés.':
    'Welcome period over: these points are locked.',
  "Bonus de bienvenue jusqu'au {date}.": 'Welcome bonus until {date}.',
  'Bonus de bienvenue.': 'Welcome bonus.',
  'Votre priorité': 'Your priority',
  ' / {max} points': ' / {max} points',
  "Un chauffeur tout près du client reçoit la course en premier. Sinon, elle est proposée d'abord au chauffeur qui a le plus de points.":
    'A driver very close to the passenger gets the ride first. Otherwise, it is offered first to the driver with the most points.',
  'En attente de sa première course': 'Waiting for their first ride',
  'Prime reçue': 'Bonus received',
  Annulé: 'Cancelled',
  'Inscrivez-vous sur Babana avec mon code de parrainage {code} : {link}':
    'Sign up on Babana with my referral code {code}: {link}',
  'Parrainage indisponible pour le moment.':
    'Referral is unavailable right now.',
  '{amount} sur votre solde pour chaque client parrainé':
    '{amount} on your balance for each passenger you refer',
  'Le parrainage est en pause : aucune prime pour le moment.':
    'Referral is paused: no bonus for now.',
  'La prime est versée quand le client règle sa première course avec un autre chauffeur que vous.':
    'The bonus is paid when the passenger pays for their first ride with a driver other than you.',
  'QR code du code de parrainage {code}': 'QR code of referral code {code}',
  'Mon code': 'My code',
  "Le client scanne le QR code avec l'appareil photo de son téléphone, ou saisit le code dans Babana (Profil › Code de parrainage) dans les {days} jours qui suivent son inscription.":
    'The passenger scans the QR code with their phone camera, or enters the code in Babana (Profile › Referral code) within {days} days of signing up.',
  'Partager mon lien': 'Share my link',
  'Clients parrainés': 'Referred passengers',
  'En attente': 'Pending',
  'Primes reçues': 'Bonuses received',
  Gagné: 'Earned',
  'Mes filleuls': 'My referrals',
  "Aucun client parrainé pour l'instant.": 'No referred passengers yet.',
  '{state} le {date}': '{state} on {date}',
  'Inscrit le {date}': 'Signed up on {date}',
  'Le gestionnaire de flotte est prévenu et vous contactera.':
    'The fleet manager has been told and will contact you.',
  'Vous êtes hors ligne : vous ne recevrez plus de courses.':
    'You are offline: you will not receive any more rides.',
  'Retour à ma moto': 'Back to my motorbike',
  'Quelques mots (facultatif) : ce qui se passe, où vous êtes':
    'A few words (optional): what is happening, where you are',
  'Je ne peux plus rouler': 'I can no longer ride',
  'Vous passerez hors ligne et ne recevrez plus de courses.':
    'You will go offline and will not receive any more rides.',
  Encaissée: 'Paid',
  'La note n’a pas pu être enregistrée.': 'The rating could not be saved.',
  'Impossible de charger vos courses pour le moment.':
    'Your rides could not be loaded right now.',
  'Notez votre client': 'Rate your passenger',
  'Votre note du client': 'Your rating of the passenger',
  'Proposition sans réponse': 'Unanswered offer',
  'Course annulée': 'Ride cancelled',
  "Impossible de charger l'historique de vos points pour le moment.":
    'Your points history could not be loaded right now.',
  "Une proposition laissée sans réponse ou une course acceptée puis annulée fait perdre des points. Chaque course terminée en rend, jusqu'au maximum.":
    'An offer left unanswered, or a ride accepted then cancelled, loses points. Every completed ride gives some back, up to the maximum.',
  "Aucun mouvement pour l'instant.": 'No changes yet.',
  'Sonnerie des courses': 'Ride ringtone',
  Volume: 'Volume',
  'Par rapport au volume des alarmes du téléphone':
    "Relative to the phone's alarm volume",
  Vibrations: 'Vibration',
  "Avec la sonnerie d'une nouvelle course": 'With the ringtone of a new ride',
  'Tester la sonnerie': 'Test the ringtone',
  'Trois secondes, au volume choisi': 'Three seconds, at the chosen volume',
  Confidentialité: 'Privacy',
  'Masquer mes revenus': 'Hide my earnings',
  'Sur la carte, le montant du jour est remplacé par ••••. Il reste dans « Ma caisse ».':
    "On the map, today's amount is replaced by ••••. It is still in “My cash”.",
  'Bulle flottante': 'Floating bubble',
  "En ligne, l'icône Babana reste par-dessus les autres applis":
    'While online, the Babana icon stays on top of other apps',
  'Impossible de confirmer. Réessayez.': 'Could not confirm. Try again.',
  'Encaissement espèces': 'Cash payment',
  'Montant à encaisser': 'Amount to collect',
  'Confirmez le montant reçu du client.':
    'Confirm the amount received from the passenger.',
  'Note enregistrée. Vous pourrez la modifier dans « Mes courses ».':
    'Rating saved. You can change it in “My rides”.',
  'Note en attente du réseau — elle partira dès que la connexion revient.':
    'Rating waiting for the network — it will be sent as soon as the connection is back.',
  'Encaissement enregistré.': 'Payment recorded.',
  Terminé: 'Done',
  'Encaissement en attente — il sera renvoyé dès que la connexion revient.':
    'Payment pending — it will be sent again as soon as the connection is back.',
  "Confirmer l'encaissement": 'Confirm the payment',
  'Impossible de charger le détail de votre note pour le moment.':
    'The details of your rating could not be loaded right now.',
  'Points de note': 'Rating points',
  'Vos points dépendent de la moyenne retenue ci-dessous.':
    'Your points depend on the average used below.',
  'Avis de vos clients': 'Reviews from your passengers',
  'Moyenne de ces avis': 'Average of these reviews',
  'Notes de départ': 'Starting ratings',
  'Moyenne retenue': 'Average used',
  'Chaque chauffeur commence avec {count} notes de {stars} étoiles : quelques avis ne suffisent pas à faire chuter vos points.':
    'Every driver starts with {count} ratings of {stars} stars: a few reviews are not enough to bring your points down.',
  Paliers: 'Levels',
  'Au-dessus de ★ {value}': 'Above ★ {value}',
  'Votre palier': 'Your level',
  Recharge: 'Top-up',
  'Commission de course': 'Ride commission',
  Ajustement: 'Adjustment',
  'Prime de parrainage': 'Referral bonus',
  Retrait: 'Withdrawal',
  'Recharge demandée': 'Top-up requested',
  'Retrait demandé': 'Withdrawal requested',
  'Indiquez un montant en FCFA.': 'Enter an amount in FCFA.',
  'Solde indisponible pour le moment. Toucher pour réessayer.':
    'Balance unavailable right now. Tap to try again.',
  'Fonds disponibles · {amount}': 'Available funds · {amount}',
  Recharger: 'Top up',
  'Retirer des fonds': 'Withdraw funds',
  Plus: 'More',
  'Limite du solde': 'Balance limit',
  'Solde insuffisant': 'Insufficient balance',
  'Tout semble être en ordre': 'Everything looks fine',
  'Limite : {limit} · rechargez pour passer en ligne':
    'Limit: {limit} · top up to go online',
  'Limite : {limit} · {margin} avant le blocage':
    'Limit: {limit} · {margin} before you are blocked',
  'Historique des opérations': 'Transaction history',
  'Aucun résultat': 'No results',
  "Vous n'avez pas encore effectué d'opérations":
    'You have not made any transactions yet',
  "en attente de l'agence": 'waiting for the agency',
  'Refusée : {reason}': 'Declined: {reason}',
  Refusée: 'Declined',
  'reçu {reference}': 'receipt {reference}',
  'Comment fonctionne le solde': 'How the balance works',
  "Chaque course terminée débite {percent} % de son prix. Au-dessous de la limite, le passage en ligne est refusé jusqu'à la prochaine recharge.":
    'Every completed ride deducts {percent}% of its price. Below the limit, going online is refused until the next top-up.',
  'Recharger le solde': 'Top up the balance',
  "Indiquez le montant que vous déposerez à l'agence. Votre solde est crédité quand l'agence vous remet le reçu.":
    'Enter the amount you will deposit at the agency. Your balance is credited when the agency gives you the receipt.',
  "Disponible : {amount}. L'agence vous remet les espèces et débite votre solde.":
    'Available: {amount}. The agency gives you the cash and deducts it from your balance.',
  'Montant en FCFA': 'Amount in FCFA',
  '{submitted}/{total} déposées': '{submitted}/{total} submitted',
  'Étape 2 sur 2 · Documents': 'Step 2 of 2 · Documents',
  'Vos documents': 'Your documents',
  'Prenez une photo nette de chaque pièce. Elles ne sont jamais partagées publiquement.':
    'Take a clear photo of each document. They are never shared publicly.',
  "L'envoi a été interrompu. Réessayez, votre photo est conservée.":
    'The upload was interrupted. Try again, your photo is kept.',
  "Indiquez la date d'expiration du permis (AAAA-MM-JJ).":
    'Enter the licence expiry date (YYYY-MM-DD).',
  'La photo est encore trop lourde. Reprenez-la de plus loin.':
    'The photo is still too large. Take it again from further away.',
  'La prise de photo a échoué. Réessayez.':
    'Taking the photo failed. Try again.',
  'Motif : {reason}': 'Reason: {reason}',
  "Date d'expiration (AAAA-MM-JJ)": 'Expiry date (YYYY-MM-DD)',
  "Réessayer l'envoi": 'Retry the upload',
  Galerie: 'Gallery',
  'À déposer': 'To submit',
  'En cours de validation': 'Being reviewed',
  Validé: 'Approved',
  'Refusé — à renvoyer': 'Declined — send again',
  'Dossier en cours de validation': 'Application being reviewed',
  'Une pièce demande votre attention avant que le dossier puisse être validé.':
    'A document needs your attention before the application can be approved.',
  'Vos pièces sont déposées. Un gestionnaire les vérifie — vous serez prévenu.':
    'Your documents are submitted. A manager is checking them — you will be notified.',
  'Déposer ce document': 'Submit this document',
  'Renvoyer ce document': 'Send this document again',
  'Étape 1 sur 2 · Profil': 'Step 1 of 2 · Profile',
  'Votre inscription': 'Your sign-up',
  "Vérifiez vos informations, puis déposez votre permis et votre pièce d'identité. Un gestionnaire validera votre dossier.":
    'Check your details, then submit your licence and your ID. A manager will approve your application.',
  'Compte sans nom': 'Account without a name',
  'Votre compte est suspendu': 'Your account is suspended',
  "Votre dossier n'a pas été retenu": 'Your application was not accepted',
  Motif: 'Reason',
  "Aucun motif n'a été communiqué. Contactez le support pour en savoir plus.":
    'No reason was given. Contact support to find out more.',
  'Corrigez ce qui est signalé, renvoyez les pièces concernées, puis attendez un nouvel examen.':
    'Fix what is flagged, send the documents concerned again, then wait for a new review.',
  'Vous pouvez corriger les pièces concernées et les renvoyer pour un nouvel examen.':
    'You can fix the documents concerned and send them again for a new review.',
  'Corriger et renvoyer mes pièces': 'Fix and resend my documents',
  'Permis de conduire': 'Driving licence',
  "Pièce d'identité": 'ID document',
  'Photo de profil': 'Profile photo',
  'Pas encore déposé': 'Not submitted yet',
  Refusé: 'Declined',
  // Se former (TRAINING, 21 décembre)
  'Se former': 'Training',
  '{count} à lire': '{count} to read',
  'La formation n’a pas pu être chargée. Toucher pour réessayer.': 'Training could not be loaded. Tap to try again.',
  'Aucune fiche pour le moment.': 'No cards yet.',
  'Les bons gestes, en quelques minutes': 'Good habits, in a few minutes',
  '{count} fiche lue sur {total}': '{count} card read out of {total}',
  '{count} fiches lues sur {total}': '{count} cards read out of {total}',
  '✓ Lue': '✓ Read',
  'J’ai compris': 'Got it',
  'Pas de réseau. Réessayez.': 'No network. Try again.',
};

addTranslations('en', EN);
