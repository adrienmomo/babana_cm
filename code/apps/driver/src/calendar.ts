import { getLocale, type Locale } from '@babana/i18n';

/**
 * Noms des jours et des mois, dans la langue courante (I18N-EN). Une table par langue plutôt qu'une
 * traduction par mot : en français, « mars » est à la fois la forme courte et la forme longue, ce
 * qu'une clé unique ne peut pas traduire deux fois (« Mar » / « March »). Écrits à la main, comme
 * avant -- l'app ne dépend pas des noms que fournit (ou non) le moteur JavaScript du téléphone.
 */
const NAMES: Record<
  Locale,
  { weekdaysShort: string[]; weekdaysLong: string[]; monthsShort: string[]; monthsLong: string[] }
> = {
  fr: {
    weekdaysShort: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    weekdaysLong: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
    monthsShort: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    monthsLong: [
      'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
      'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
    ],
  },
  en: {
    weekdaysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    weekdaysLong: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    monthsLong: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ],
  },
};

export function weekdayShort(date: Date): string {
  return NAMES[getLocale()].weekdaysShort[date.getDay()] ?? '';
}

export function weekdayLong(date: Date): string {
  return NAMES[getLocale()].weekdaysLong[date.getDay()] ?? '';
}

export function monthShort(date: Date): string {
  return NAMES[getLocale()].monthsShort[date.getMonth()] ?? '';
}

export function monthLong(date: Date): string {
  return NAMES[getLocale()].monthsLong[date.getMonth()] ?? '';
}

/** « vendredi 27 novembre » / « Friday 27 November ». */
export function longDay(date: Date): string {
  return `${weekdayLong(date)} ${date.getDate()} ${monthLong(date)}`;
}
