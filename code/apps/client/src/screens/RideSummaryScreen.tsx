import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, makeStyles, TextField } from '@babana/ui';
import { ApiError, translateApiError } from '@babana/api-client';
import { offlineRunner } from '../offline';
import { visibleFareLines } from '../components/fareBreakdown';
import { formatDistance, formatMoney } from '../format';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * Résumé de fin de course (L6-09). **Ce que le serveur a écrit dans `ride.completed`, jamais ce
 * que l'app a accumulé pendant le suivi** (spécification) : `route.params` porte les mêmes
 * chiffres que le message reçu par TrackingScreen, transmis tels quels -- c'est ce qu'un client
 * relira en cas de litige.
 *
 * **Aucune immatriculation ni identité du chauffeur ici** -- décision explicite (doute du 26 août,
 * amoa/questions/REPONSES-2026-08-26.md §5) : ces données vivent exclusivement dans les
 * paramètres de route de `Tracking`, qui a disparu de la pile (`navigation.replace`) au moment
 * où cet écran se monte. Rien à effacer explicitement, il n'y a simplement plus rien qui la porte.
 *
 * **La notation est autorisée hors connexion** (L6-16, spécification) : `handleSubmitRating`
 * passe par `offlineRunner`, jamais `apiClient` directement -- mise en file automatique sur un
 * réseau absent, rejouée à la reconnexion avec la même clé d'idempotence. Le serveur n'accepte
 * une note que sur une course encaissée (L4-09) : avant la confirmation du chauffeur, il répond
 * RATING_NOT_ALLOWED et le bouton reste disponible pour réessayer.
 *
 * « Paiement en espèces », jamais « Payé » : cet écran s'ouvre à `ride.completed`, avant que le
 * chauffeur ait confirmé l'encaissement.
 */

type Props = NativeStackScreenProps<ClientParamList, 'RideSummary'>;

const RATING_VALUES = [1, 2, 3, 4, 5] as const;

function formatDuration(durationSeconds: number): string {
  return `${Math.max(1, Math.round(durationSeconds / 60))} min`;
}

/**
 * Trajet non relevé (J24, amoa/questions/L6-13.md) : `distanceMeters` / `durationSeconds` sont
 * `null` quand le service temps réel n'a pas accumulé le trajet (`measured === false`). On
 * l'affiche comme tel -- « Trajet non relevé » -- plutôt qu'un « 0 m · 1 min » qui aurait
 * l'aplomb d'un fait sur le résumé qu'un client relira en cas de litige (D30, D43).
 */
function formatTripMeta(distanceMeters: number | null, durationSeconds: number | null): string {
  if (distanceMeters === null || durationSeconds === null) return t('Trajet non relevé');
  return `${formatDistance(distanceMeters)} · ${formatDuration(durationSeconds)}`;
}

export function RideSummaryScreen({ route, navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { rideId, distanceMeters, durationSeconds, amount, breakdown } = route.params;

  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitQueued, setSubmitQueued] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleSubmitRating() {
    if (rating === null || submitting || submitQueued) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await offlineRunner.attempt('rateRide', {
        pathParams: { id: rideId },
        body: comment.trim() ? { rating, comment: comment.trim() } : { rating },
        // Synchrone, avant que la promesse ci-dessus ne se résolve (échec réseau) -- l'attente
        // peut durer jusqu'à la prochaine reconnexion.
        onQueued: () => {
          setSubmitting(false);
          setSubmitQueued(true);
        },
      });
      setSubmitted(true);
    } catch (cause) {
      // Une erreur réseau ne fait jamais rejeter cette promesse (mise en file à la place,
      // ci-dessus) -- seule reste une erreur métier.
      setSubmitError(cause instanceof ApiError ? translateApiError(cause) : t("L'envoi de la note a échoué. Réessayez."));
      setSubmitQueued(false);
    } finally {
      setSubmitting(false);
    }
  }

  function handleRetryNow() {
    // Ne relance pas `handleSubmitRating()` -- l'envoi initial reste en attente dans
    // `offlineRunner` avec sa propre clé d'idempotence ; `flush()` retente ce qui est déjà en
    // file, sans en créer une seconde.
    // `flush()` ne rejette jamais (manager.ts -- une reconnexion future réessaiera), le `catch`
    // ici n'est qu'une garde contre un rejet imprévu ; rien de plus à faire depuis un écran.
    offlineRunner.flush().catch(() => {});
  }

  function handleDone() {
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.amountBox} testID="ride-summary-amount-box">
        <Text style={styles.amount}>{formatMoney(amount)}</Text>
        <Text style={styles.payment} testID="ride-summary-payment">
          {t('Paiement en espèces au chauffeur')}
        </Text>
        <View style={styles.breakdown} testID="ride-summary-breakdown">
          {visibleFareLines(breakdown).map((line) => (
            <View style={styles.breakdownRow} key={line.key}>
              <Text style={styles.breakdownLabel}>{t(line.label)}</Text>
              <Text style={styles.breakdownValue}>
                {`${line.subtract ? '-' : ''}${formatMoney(Math.abs(Number(breakdown[line.key])))}`}
              </Text>
            </View>
          ))}
        </View>
        <Text style={styles.tripMeta} testID="ride-summary-trip-meta">
          {formatTripMeta(distanceMeters, durationSeconds)}
        </Text>
      </View>

      <View style={styles.ratingBox} testID="rating-box">
        <Text style={styles.ratingTitle}>{t("Comment s'est passée votre course ?")}</Text>
        <View style={styles.stars}>
          {RATING_VALUES.map((value) => (
            <Pressable
              key={value}
              testID={`rating-star-${value}`}
              accessibilityRole="button"
              accessibilityLabel={t('Noter {value} sur 5', { value })}
              disabled={submitting || submitted}
              onPress={() => setRating(value)}
            >
              <Text style={[styles.star, rating !== null && value <= rating ? styles.starFilled : null]}>★</Text>
            </Pressable>
          ))}
        </View>

        {submitted ? (
          <Text style={styles.thanksText} testID="rating-thanks">
            {t('Merci pour votre note !')}
          </Text>
        ) : submitQueued ? (
          <View testID="rating-queued">
            <Text style={styles.queuedText}>
              {t('Note en attente — elle sera envoyée dès que la connexion revient.')}
            </Text>
            <Button testID="rating-retry" label={t('Réessayer maintenant')} variant="secondary" onPress={handleRetryNow} />
          </View>
        ) : (
          <>
            <TextField
              testID="rating-comment"
              style={styles.commentInput}
              placeholder={t('Un commentaire (optionnel)')}
              value={comment}
              onChangeText={setComment}
              maxLength={500}
              multiline
              editable={!submitting}
            />
            {submitError ? <Text style={styles.errorText}>{submitError}</Text> : null}
            <Button
              testID="submit-rating"
              label={t('Envoyer la note')}
              variant="secondary"
              onPress={handleSubmitRating}
              disabled={rating === null || submitting}
            />
          </>
        )}
      </View>

      <Button testID="view-invoice" label={t('Voir la facture')} variant="secondary" onPress={() => navigation.navigate('Invoice', { rideId })} />
      <Button testID="ride-summary-done" label={t('Terminer')} onPress={handleDone} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  // Langage des maquettes Stitch (29 novembre) : montant en carte vedette, note en carte bordée.
  container: {
    flex: 1,
    backgroundColor: c.canvas,
  },
  content: {
    padding: 16,
    gap: 14,
  },
  amountBox: {
    gap: 8,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  payment: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  amount: {
    color: c.ink,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  breakdown: {
    gap: 2,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  breakdownLabel: {
    color: c.inkSoft,
  },
  breakdownValue: {
    color: c.inkSoft,
    fontVariant: ['tabular-nums'],
  },
  tripMeta: {
    color: c.muted,
  },
  ratingBox: {
    gap: 12,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  ratingTitle: {
    color: c.ink,
    fontSize: 17,
    fontWeight: '800',
  },
  stars: {
    flexDirection: 'row',
    gap: 8,
  },
  star: {
    fontSize: 32,
    color: c.borderStrong,
  },
  starFilled: {
    color: c.warning,
  },
  commentInput: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    padding: 12,
    minHeight: 72,
    color: c.ink,
    backgroundColor: c.surfaceMuted,
    textAlignVertical: 'top',
  },
  errorText: {
    color: c.dangerText,
  },
  thanksText: {
    color: c.brandText,
    fontWeight: '700',
  },
  queuedText: {
    color: c.warningText,
    marginBottom: 8,
  },
}));
