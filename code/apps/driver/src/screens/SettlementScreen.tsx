import React, { useState } from 'react';
import Animated, { BounceIn } from 'react-native-reanimated';
import { enterUp, fadeOut, layout } from '../motion';
import { StarRating } from '@babana/ui';
import { Pressable, Text, View } from 'react-native';
import { buttonLabelsOf, buttonsOf, makeStyles, radius } from '../theme';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError, translateApiError } from '@babana/api-client';
import { offlineRunner } from '../offline';
import { formatMoney } from '../format';
import { replaceWithHome } from '../navigation/transitions';
import type { DriverParamList } from '../navigation/types';

/**
 * Confirmation d'encaissement espèces (L6-14, D9).
 *
 * **Le chauffeur confirme un chiffre, il n'en déclare pas un** (L4-05) : le montant affiché est
 * celui qui est dû (transmis par la navigation depuis la course terminée), et **il n'y a aucun
 * champ de saisie** -- autoriser une saisie ouvrirait la sous-déclaration.
 *
 * Depuis le 29 novembre, il n'y a plus d'encaisse à remettre ni de plafond (le solde seul) :
 * après confirmation, l'écran dit simplement que l'encaissement est enregistré.
 *
 * Hors connexion (L6-16, action autorisée) : `offlineRunner.attempt()` (`../offline.ts`) met la
 * confirmation en file dès le premier échec réseau et la rejoue automatiquement à la prochaine
 * reconnexion, avec la MÊME clé d'idempotence -- un encaissement rejoué ne produit jamais de
 * double encaissement (Odoo, `babana.idempotency.record`). La file survit à un redémarrage de l'app
 * (`AsyncStorage`, `@babana/api-client/offline`). Le bouton « Réessayer maintenant » ne fait que
 * forcer une tentative immédiate (`flush()`) plutôt que d'attendre la reconnexion automatique --
 * la promesse que cet écran attend déjà (`handleConfirm`, ci-dessous) est la même dans les deux
 * cas, elle se résout dès que l'une ou l'autre réussit.
 */

type Props = NativeStackScreenProps<DriverParamList, 'Settlement'>;

type Phase = 'idle' | 'confirming' | 'settled' | 'queued' | 'error';

export function SettlementScreen({ route, navigation }: Props) {
  const styles = useStyles();
  const { rideId, amount, direct } = route.params;

  const [phase, setPhase] = useState<Phase>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleConfirm() {
    if (phase === 'confirming' || phase === 'settled') return;
    setPhase('confirming');
    setErrorMessage(null);
    try {
      await offlineRunner.attempt('settleRide', {
        pathParams: { id: rideId },
        body: { amountCollected: amount },
        // Synchrone, avant que la promesse ci-dessus ne se résolve (échec réseau) -- bascule
        // l'affichage tout de suite, sans attendre un succès qui peut survenir bien plus tard.
        onQueued: () => setPhase('queued'),
      });
      setPhase('settled');
    } catch (error) {
      // Erreur métier (SETTLEMENT_AMOUNT_MISMATCH, transition invalide...) -- la seule façon
      // dont `attempt()` peut encore rejeter : un réseau absent ne fait jamais échouer cette
      // promesse, il la met en file et la laisse en attente (ci-dessus).
      setErrorMessage(error instanceof ApiError ? translateApiError(error) : 'Impossible de confirmer. Réessayez.');
      setPhase('error');
    }
  }

  function handleRetryNow() {
    // Ne relance pas `handleConfirm()` -- l'appel initial reste en attente dans `offlineRunner`
    // avec sa clé d'idempotence propre ; en relancer un second créerait une seconde clé pour la
    // même intention. `flush()` retente simplement ce qui est déjà en file.
    // `flush()` ne rejette jamais (manager.ts -- une reconnexion future réessaiera), le `catch`
    // ici n'est qu'une garde contre un rejet imprévu ; rien de plus à faire depuis un écran.
    offlineRunner.flush().catch(() => {});
  }

  // Note du client (2 novembre) : proposée ici, à la fin de la course, sans bloquer l'encaissement
  // ni « Terminé ». Chaque appui l'envoie (et la remplace) ; elle se corrige plus tard dans
  // « Mes courses ». Hors connexion, elle attend dans la même file que l'encaissement.
  const [clientRating, setClientRating] = useState<number | null>(null);
  const [ratingPhase, setRatingPhase] = useState<'idle' | 'saved' | 'queued' | 'error'>('idle');
  const [ratingError, setRatingError] = useState<string | null>(null);

  async function handleRateClient(value: number) {
    setClientRating(value);
    setRatingError(null);
    try {
      await offlineRunner.attempt('rateClient', {
        pathParams: { id: rideId },
        body: { rating: value },
        onQueued: () => setRatingPhase('queued'),
      });
      setRatingPhase('saved');
    } catch (error) {
      setRatingError(error instanceof ApiError ? translateApiError(error) : 'La note n’a pas pu être enregistrée.');
      setRatingPhase('error');
    }
  }

  return (
    <View style={styles.container} testID="settlement-screen">
      <Animated.Text style={styles.title} entering={enterUp(0)}>
        Encaissement espèces
      </Animated.Text>

      {/* 29 novembre : le montant dans une carte teal, qui entre en premier -- c'est ce que le
          chauffeur doit lire d'un coup d'œil, billets en main. */}
      <Animated.View style={styles.amountBlock} entering={enterUp(1)}>
        <Text style={styles.amountLabel}>Montant à encaisser</Text>
        <Text style={styles.amount} testID="settlement-amount">
          {formatMoney(amount)}
        </Text>
        <Text style={styles.amountHint}>Confirmez le montant reçu du client.</Text>
      </Animated.View>

      {/* Course directe (27 novembre) : le client n'a pas de compte -- rien à noter. */}
      {direct ? null : (
      <Animated.View style={styles.ratingCard} testID="settlement-client-rating" entering={enterUp(2)} layout={layout}>
        <Text style={styles.ratingTitle}>Notez votre client</Text>
        <StarRating value={clientRating} onChange={handleRateClient} size={36} testIDPrefix="settlement-client" />
        {ratingPhase === 'saved' ? (
          <Text style={styles.ratingHint}>Note enregistrée. Vous pourrez la modifier dans « Mes courses ».</Text>
        ) : ratingPhase === 'queued' ? (
          <Text style={styles.ratingQueued}>Note en attente du réseau — elle partira dès que la connexion revient.</Text>
        ) : ratingError ? (
          <Text style={styles.error}>{ratingError}</Text>
        ) : null}
      </Animated.View>
      )}

      {phase === 'settled' ? (
        <Animated.View style={styles.result} testID="settlement-result" entering={enterUp(0)}>
          <Animated.View style={styles.check} entering={BounceIn.duration(520)}>
            <Text style={styles.checkMark}>✓</Text>
          </Animated.View>
          <Text style={styles.resultLine} testID="settlement-confirmed">
            Encaissement enregistré.
          </Text>
          <Pressable
            testID="settlement-done"
            accessibilityRole="button"
            onPress={() => replaceWithHome(navigation)}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryLabel}>Terminé</Text>
          </Pressable>
        </Animated.View>
      ) : phase === 'queued' ? (
        <Animated.View style={styles.pending} testID="settlement-queued" entering={enterUp(0)} exiting={fadeOut}>
          <Text style={styles.pendingText}>
            Encaissement en attente — il sera renvoyé dès que la connexion revient.
          </Text>
          <Pressable testID="settlement-retry" accessibilityRole="button" onPress={handleRetryNow} style={styles.primaryButton}>
            <Text style={styles.primaryLabel}>Réessayer maintenant</Text>
          </Pressable>
        </Animated.View>
      ) : (
        <>
          {errorMessage ? (
            <Text style={styles.error} testID="settlement-error">
              {errorMessage}
            </Text>
          ) : null}
          <Pressable
            testID="settlement-confirm"
            accessibilityRole="button"
            accessibilityLabel="Confirmer l'encaissement"
            disabled={phase === 'confirming'}
            onPress={handleConfirm}
            style={({ pressed }) => [styles.primaryButton, pressed ? styles.pressed : null]}
          >
            <Text style={styles.primaryLabel}>
              {phase === 'confirming' ? 'Confirmation…' : "Confirmer l'encaissement"}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    padding: 24,
    gap: 20,
    backgroundColor: c.surface,
  },
  title: {
    color: c.ink,
    fontSize: 22,
    fontWeight: '700',
  },
  amountBlock: {
    gap: 6,
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: c.brandSoft,
    borderWidth: 1,
    borderColor: c.brandBorder,
  },
  check: {
    alignSelf: 'center',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: c.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: {
    color: c.onBrand,
    fontSize: 34,
    fontWeight: '800',
  },
  amountLabel: {
    color: c.muted,
  },
  amount: {
    color: c.ink,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  amountHint: {
    color: c.muted,
    fontSize: 12,
    textAlign: 'center',
  },
  result: {
    gap: 12,
  },
  resultLine: {
    fontSize: 16,
    fontWeight: '600',
    color: c.ink,
    textAlign: 'center',
  },
  pending: {
    gap: 12,
  },
  pendingText: {
    color: c.warningText,
  },
  error: {
    color: c.dangerText,
  },
  ratingCard: {
    gap: 6,
    alignItems: 'center',
    padding: 12,
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: c.border,
  },
  ratingTitle: {
    fontWeight: '600',
    color: c.ink,
  },
  ratingHint: {
    color: c.muted,
    textAlign: 'center',
  },
  ratingQueued: {
    color: c.warningText,
    textAlign: 'center',
  },
  primaryButton: {
    ...buttonsOf(c).base,
    ...buttonsOf(c).lg,
    ...buttonsOf(c).primary,
  },
  primaryLabel: {
    ...buttonLabelsOf(c).lg,
    ...buttonLabelsOf(c).primary,
  },
  pressed: {
    opacity: 0.85,
  },
}));
