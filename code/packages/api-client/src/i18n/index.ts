import { addTranslations } from '@babana/i18n';
import { GENERIC_MESSAGE, USER_MESSAGES } from '../http/errors';
import { QUICK_MESSAGE_LABELS } from '../realtime/quickMessages';
import { EN_GENERIC_MESSAGE, EN_QUICK_MESSAGE_LABELS, EN_USER_MESSAGES } from './en';

/** Déclarées au chargement du paquet : l'anglais de chaque phrase, sous sa clé française. */
export function englishCatalog(): Record<string, string> {
  const catalog: Record<string, string> = { [GENERIC_MESSAGE]: EN_GENERIC_MESSAGE };
  for (const [code, french] of Object.entries(USER_MESSAGES)) {
    catalog[french] = EN_USER_MESSAGES[code as keyof typeof EN_USER_MESSAGES];
  }
  for (const [code, french] of Object.entries(QUICK_MESSAGE_LABELS)) {
    catalog[french] = EN_QUICK_MESSAGE_LABELS[code as keyof typeof EN_QUICK_MESSAGE_LABELS];
  }
  return catalog;
}

addTranslations('en', englishCatalog());
