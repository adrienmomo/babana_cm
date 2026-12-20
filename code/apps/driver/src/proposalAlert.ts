import { AppState, Platform } from 'react-native';
import PushNotification, { Importance } from 'react-native-push-notification';
import { startProposalRingtone, stopProposalRingtone } from './ringtone';
import { bringAppToFront } from './floatingBubble';
import { t } from '@babana/i18n';

/**
 * Alerte de proposition (L6-12, critère d'acceptation 1 -- réveille l'appareil, produit un
 * signal sonore et une vibration). Un chauffeur en circulation ne regarde pas son écran, la
 * proposition doit s'imposer (spécification).
 *
 * **Notification LOCALE, pas distante** : déclenchée par l'app elle-même à la réception de
 * `proposal.new` sur la connexion WebSocket déjà ouverte -- `react-native-push-notification`
 * sert ici uniquement son mécanisme de notification système (canal Android à importance haute :
 * réveille l'écran, joue le son, vibre, un seul mécanisme pour les trois exigences). La
 * notification distante hors connexion (Firebase/APNs) reste L7-04, une tâche distincte, hors
 * périmètre ce soir -- voir `android/app/src/main/AndroidManifest.xml`, qui n'enregistre donc
 * que les composants strictement nécessaires au local (aucun récepteur Firebase).
 */

// 15 novembre : canaux silencieux -- la sonnerie (`ringtone.ts`, en boucle, volume alarme) porte le
// son et la vibration ; un canal Android garde le son de sa création, d'où de nouveaux identifiants.
const PROPOSAL_CHANNEL_ID = 'proposal-alert-v2';
// App déjà à l'écran : la proposition s'y affiche, la bannière système (heads-up) n'en masquerait
// que le haut -- le prix (vu le 30 octobre). Même son, même vibration, sans bannière : importance
// par défaut. Un canal Android garde l'importance de sa création, d'où un second canal.
const PROPOSAL_FOREGROUND_CHANNEL_ID = 'proposal-alert-foreground-v2';
// Identifiant fixe et réutilisé, jamais un nouvel identifiant par proposition -- une seule
// notification peut exister à la fois (L6-12, critère 5 : deux propositions ne s'affichent
// jamais simultanément côté écran, donc jamais deux alertes non plus). Poser la même la remplace
// plutôt que d'en empiler une seconde.
// Numérique sous forme de chaîne : sur Android, react-native-push-notification fait un
// Integer.parseInt de l'identifiant et ne poste rien s'il échoue (« failed to send push
// notification »). Un identifiant fixe, pas un compteur : une seule alerte de proposition à la
// fois, la suivante remplace la précédente.
const PROPOSAL_NOTIFICATION_ID = '4201';

let configured = false;

/** Point d'accroche unique (même discipline que `bootstrap.ts::configureMapsProvider`/
 * `configureMapsProvider`) -- crée le canal de notification une seule fois, avant toute alerte. */
export function configureProposalAlerts(): void {
  if (configured) return;
  configured = true;

  PushNotification.configure({
    // popInitialNotification: false -- cet écran ne relit jamais une notification passée au
    // démarrage de l'app (`proposal.new` est un événement temps réel, jamais rejoué depuis une
    // notification système).
    popInitialNotification: false,
    requestPermissions: Platform.OS === 'ios',
  });

  PushNotification.createChannel(
    {
      channelId: PROPOSAL_CHANNEL_ID,
      channelName: t('Proposition de course'),
      channelDescription: t('Alerte à la réception d’une nouvelle proposition de course'),
      playSound: false,
      importance: Importance.HIGH,
      vibrate: false,
    },
    () => {
      // Le second argument (booléen "déjà existant") ne change rien ici -- createChannel est
      // idempotent côté natif, appelé une seule fois de toute façon (configured, ci-dessus).
    }
  );

  PushNotification.createChannel(
    {
      channelId: PROPOSAL_FOREGROUND_CHANNEL_ID,
      channelName: t('Proposition de course (app ouverte)'),
      channelDescription: t('Bandeau discret à la réception d’une proposition quand l’app est déjà à l’écran'),
      playSound: false,
      importance: Importance.DEFAULT,
      vibrate: false,
    },
    () => {}
  );
}

/** Déclenche l'alerte -- réveille l'appareil, joue le son, vibre (critère 1). `message` reste
 * court et sans donnée sensible au-delà de ce que l'écran de verrouillage affiche déjà à
 * n'importe quelle notification (D20 -- pas de montant ni de point exact dans le texte système,
 * l'écran lui-même porte le détail une fois l'app ouverte). */
export function alertIncomingProposal(expiresAt?: string | null): void {
  const foreground = AppState.currentState === 'active';
  startProposalRingtone(expiresAt);
  // 15 novembre : app cachée, la proposition la ramène au premier plan (icône flottante, point 9).
  if (!foreground) bringAppToFront();
  PushNotification.localNotification({
    id: PROPOSAL_NOTIFICATION_ID,
    channelId: foreground ? PROPOSAL_FOREGROUND_CHANNEL_ID : PROPOSAL_CHANNEL_ID,
    title: t('Nouvelle proposition de course'),
    message: t('Une course vous est proposée -- ouvrez l’app pour répondre.'),
    playSound: false,
    vibrate: false,
    priority: foreground ? 'default' : 'high',
    importance: foreground ? 'default' : 'high',
  });
}

/** Efface l'alerte -- acceptée, refusée, ou expirée : plus rien à signaler (appelé au démontage
 * de `ProposalScreen`, quelle que soit l'issue). */
export function dismissProposalAlert(): void {
  stopProposalRingtone();
  PushNotification.cancelLocalNotification(PROPOSAL_NOTIFICATION_ID);
}
