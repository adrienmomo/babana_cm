import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { makeStyles } from '../theme';
import type { ConnectionState } from '@babana/api-client';
import { onRealtimeConnectionStateChange, realtimeClient } from '../realtime';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * Indicateur de connexion permanent (L6-16, critère 1) : trois états distincts, jamais deux --
 * `ConnectionState` (`@babana/api-client`, `realtime/handlers.ts`) porte déjà exactement cette
 * distinction, posée en L6-04 en prévision de cet écran (voir son commentaire de tête). Aucun
 * second mécanisme de détection réseau : la connexion WebSocket est le seul signal de
 * connectivité que l'app connaisse aujourd'hui.
 *
 * `connecting` se lit « dégradé » (spécification) : une reconnexion est en cours, toute écriture
 * tentée pendant ce temps est mise en file (`../offline.ts`, `@babana/api-client/offline`) --
 * jamais perdue, jamais doublée à son arrivée, mais pas encore confirmée non plus.
 */
const LABELS: Record<ConnectionState, string> = {
  connected: tl('Connecté'),
  connecting: tl('Connexion dégradée — vos actions sont mises en attente'),
  offline: tl('Hors ligne — vos actions seront envoyées au retour du réseau'),
};

export function ConnectionBanner() {
  useLocale();
  const styles = useStyles();
  const [state, setState] = useState<ConnectionState>(() => realtimeClient.getState());

  useEffect(() => onRealtimeConnectionStateChange(setState), []);

  // Rien à annoncer en fonctionnement normal (critère 1 : l'indicateur reste présent, mais un
  // bandeau vert permanent en haut de chaque écran serait plus gênant qu'utile) -- un espace
  // réservé de hauteur nulle plutôt qu'un démontage : la mise en page ne saute jamais au moment
  // où l'état change.
  return (
    <View testID="connection-banner" style={styles.container}>
      {state !== 'connected' ? (
        <View style={[styles.banner, state === 'offline' ? styles.offline : styles.connecting]}>
          <Text style={styles.text} testID="connection-banner-label">
            {t(LABELS[state])}
          </Text>
        </View>
      ) : (
        // Toujours présent dans l'arbre (accessibilité : un lecteur d'écran qui interroge cette
        // zone trouve un état, jamais une absence) -- juste sans hauteur ni couleur.
        <Text testID="connection-banner-label" style={styles.hidden} accessibilityElementsHidden>
          {t(LABELS.connected)}
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    width: '100%',
  },
  banner: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  connecting: {
    backgroundColor: c.warningSoft,
  },
  offline: {
    backgroundColor: c.dangerSoft,
  },
  text: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    color: c.ink,
  },
  // fontSize 1, pas 0 : Android (RN 0.86) lève « FontSize should be a positive value » sur une
  // taille nulle, et plante l'app dès que la connexion réussit. La hauteur nulle masque déjà.
  hidden: {
    color: c.ink,
    height: 0,
    fontSize: 1,
  },
}));
