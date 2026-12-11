import AsyncStorage from '@react-native-async-storage/async-storage';
import { onSessionLost } from './auth';

/**
 * « Nom à donner », gardé sur le téléphone (11 décembre) : un nouveau compte reste sur « Votre
 * nom » jusqu'à ce qu'il le donne -- y compris rouvert hors connexion, quand le profil
 * (`nameRequired`, décidé par le serveur) ne peut pas être relu. Ce n'est qu'une mémoire de ce
 * que le serveur a dit : connecté, son profil fait foi. Oublié à la fin de la session.
 */
const KEY = 'babana.client.namePending';

export async function loadNamePending(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    return false;
  }
}

export function rememberNamePending(pending: boolean): void {
  (pending ? AsyncStorage.setItem(KEY, '1') : AsyncStorage.removeItem(KEY)).catch(() => undefined);
}

onSessionLost(() => {
  AsyncStorage.removeItem(KEY).catch(() => undefined);
});
