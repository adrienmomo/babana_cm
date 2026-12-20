import React, { useState } from 'react';
import { Pressable, Share, Text, View } from 'react-native';
import { ApiError, translateApiError } from '@babana/api-client';
import { apiClient } from '../auth';
import { makeStyles } from '@babana/ui';
import { t, useLocale } from '@babana/i18n';

/**
 * Partage de trajet (L8-03). Déclenché depuis l'écran de suivi (spécification). `Share.share`
 * (React Native) ouvre le sélecteur natif -- WhatsApp compris, "ce que les gens utilisent ici".
 * `react-native-web` n'implémente pas `Share` : un échec y affiche le lien en clair pour copie
 * manuelle plutôt que de faire échouer silencieusement (l'export web reste un complément de
 * démonstration, D22 -- mais le lien doit rester utilisable dessus).
 */

type Status = 'idle' | 'creating' | 'active' | 'revoking' | 'error';

export interface ShareTripButtonProps {
  rideId: string;
  /** 20 décembre : faux quand le client a des contacts de confiance -- l'écran les propose
   * (TrustedContactShare) au lieu d'ouvrir d'emblée le sélecteur natif. */
  openShareSheet?: boolean;
  /** Le lien actif, ou `null` une fois le partage arrêté. */
  onShareChange?: (url: string | null) => void;
}

export function ShareTripButton({ rideId, openShareSheet = true, onShareChange }: ShareTripButtonProps) {
  const styles = useStyles();
  useLocale();
  const [status, setStatus] = useState<Status>('idle');
  const [url, setUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const startShare = async () => {
    setStatus('creating');
    setErrorMessage(null);
    try {
      const response = (await apiClient.request('createRideShare', { pathParams: { id: rideId } })) as { url: string };
      setUrl(response.url);
      setStatus('active');
      onShareChange?.(response.url);
      if (!openShareSheet) return;
      try {
        await Share.share({ message: response.url });
      } catch {
        // Sélecteur natif indisponible (export web) ou fermé par l'utilisateur -- le lien reste
        // affiché ci-dessous pour copie manuelle, ce n'est pas un échec du partage lui-même.
      }
    } catch (error) {
      setStatus('error');
      setErrorMessage(error instanceof ApiError ? translateApiError(error) : t('Le partage a échoué. Réessayez.'));
    }
  };

  const stopShare = async () => {
    setStatus('revoking');
    try {
      await apiClient.request('revokeRideShare', { pathParams: { id: rideId } });
      setUrl(null);
      setStatus('idle');
      onShareChange?.(null);
    } catch (error) {
      setStatus('active');
      setErrorMessage(error instanceof ApiError ? translateApiError(error) : t('La révocation a échoué. Réessayez.'));
    }
  };

  return (
    <View style={styles.container}>
      {(status === 'active' || status === 'revoking') && url ? (
        <>
          <Text style={styles.link} selectable testID="share-link">
            {url}
          </Text>
          <Pressable
            testID="share-stop-button"
            accessibilityRole="button"
            disabled={status === 'revoking'}
            onPress={stopShare}
            style={styles.stopButton}
          >
            <Text style={styles.stopLabel}>{status === 'revoking' ? t('Arrêt…') : t('Arrêter le partage')}</Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          testID="share-trip-button"
          accessibilityRole="button"
          disabled={status === 'creating'}
          onPress={startShare}
          style={styles.button}
        >
          <Text style={styles.buttonLabel}>{status === 'creating' ? t('Préparation…') : t('Partager le trajet')}</Text>
        </Pressable>
      )}
      {errorMessage ? (
        <Text style={styles.error} testID="share-error">
          {errorMessage}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    alignItems: 'center',
    gap: 4,
  },
  button: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: c.info,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: {
    color: c.onBrand,
    fontWeight: '700',
    fontSize: 12,
  },
  link: {
    fontSize: 11,
    color: c.info,
    maxWidth: 200,
    textAlign: 'center',
  },
  stopButton: {
    paddingVertical: 4,
  },
  stopLabel: {
    color: c.danger,
    fontSize: 11,
    fontWeight: '600',
  },
  error: {
    color: c.danger,
    fontSize: 11,
    maxWidth: 160,
    textAlign: 'center',
  },
}));
