import type { DeviceBlockerCode, OnlineBlocker } from './onlineReadiness';
import { APP_NAME } from './brand';
import { t, tl } from '@babana/i18n';

/**
 * Une ligne de « Pour passer en ligne » par motif : ce qu'il faut faire, et où le faire. Les
 * textes des motifs du serveur sont les siens (`message`) -- seul le titre de l'action vit ici.
 * Un code que cette version de l'app ne connaît pas s'affiche quand même, avec le message du
 * serveur, et ouvre le profil.
 */
export type BlockerAction =
  | { kind: 'device'; code: DeviceBlockerCode }
  | { kind: 'selfie' }
  | { kind: 'navigate'; route: 'Wallet' | 'Account' };

export interface BlockerLine {
  key: string;
  glyph: string;
  title: string;
  detail: string;
  action: BlockerAction;
}

const DEVICE_LINES: Record<DeviceBlockerCode, Omit<BlockerLine, 'key' | 'action'>> = {
  LOCATION_DISABLED: {
    glyph: '⌖',
    title: tl('Activer la localisation'),
    detail: tl('La localisation du téléphone est coupée : aucune course ne peut vous être proposée.'),
  },
  LOCATION_PERMISSION: {
    glyph: '⌖',
    title: tl("Autoriser l'accès à la position"),
    detail: tl('Votre position sert à vous proposer les clients les plus proches.'),
  },
  BACKGROUND_LOCATION_PERMISSION: {
    glyph: '◐',
    title: tl('Autoriser la position en arrière-plan'),
    // Divulgation exigée par Google Play avant la fenêtre système (code/docs/play-store-declarations.md).
    detail: tl(
      "{appName} collecte votre position pour vous proposer les courses proches et permettre au client de suivre votre arrivée, y compris lorsque l'application est fermée ou en arrière-plan, tant que vous êtes en ligne. Choisissez « Toujours autoriser »."
    ),
  },
};

const SERVER_LINES: Record<string, { glyph: string; title: string; action: BlockerAction }> = {
  SELFIE_REQUIRED: { glyph: '◉', title: tl('Prendre mon selfie'), action: { kind: 'selfie' } },
  // 13 décembre : la photo se prend sous l'avatar du profil ; le message du serveur dit si elle
  // manque ou attend sa validation.
  PROFILE_PHOTO_REQUIRED: { glyph: '◉', title: tl('Ma photo de profil'), action: { kind: 'navigate', route: 'Account' } },
  INSUFFICIENT_BALANCE: { glyph: '₣', title: tl('Recharger mon solde'), action: { kind: 'navigate', route: 'Wallet' } },
  LICENSE_EXPIRED: { glyph: '▤', title: tl('Renouveler mon permis'), action: { kind: 'navigate', route: 'Account' } },
  INSURANCE_EXPIRED: { glyph: '▤', title: tl("Renouveler l'assurance de la moto"), action: { kind: 'navigate', route: 'Account' } },
  MOTORCYCLE_NOT_ASSIGNED: { glyph: '⚑', title: tl('Obtenir une moto'), action: { kind: 'navigate', route: 'Account' } },
  DRIVER_NOT_APPROVED: { glyph: '⚑', title: tl('Faire approuver mon dossier'), action: { kind: 'navigate', route: 'Account' } },
};

export function blockerLine(blocker: OnlineBlocker): BlockerLine {
  if (blocker.source === 'device') {
    // I18N-EN : traduit à l'appel -- les tables gardent le texte français.
    const line = DEVICE_LINES[blocker.code];
    return {
      key: blocker.code,
      ...line,
      title: t(line.title),
      detail: t(line.detail, { appName: APP_NAME }),
      action: { kind: 'device', code: blocker.code },
    };
  }
  const known = SERVER_LINES[blocker.code];
  return {
    key: blocker.code,
    glyph: known?.glyph ?? '!',
    title: known ? t(known.title) : t('Action requise'),
    detail: blocker.message,
    action: known?.action ?? { kind: 'navigate', route: 'Account' },
  };
}
