import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { buttonLabelsOf, buttonsOf, makeStyles, radius, shadow } from '../theme';
import { SwipeButton } from './SwipeButton';
import { ApiError, translateApiError } from '@babana/api-client';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { locationTracker } from '../location';
import { takeSelfie } from '../selfie';
import { applyAvailability } from '../availability';
import Animated from 'react-native-reanimated';
import { enterUp, fadeOut, layout } from '../motion';

/**
 * Bascule en ligne / hors ligne (L6-11, D7). Un curseur à glisser sur toute la largeur (D20,
 * exigence non esthétique) : le chauffeur est sur sa moto, parfois avec des gants -- un geste
 * ample se fait sans viser, et ne part pas d'un effleurement (`SwipeButton.tsx`).
 *
 * **Aucune décision ici, seulement l'application de celle du serveur** (invariant 3) : Odoo
 * reste seul juge de l'éligibilité (L3-04) -- ce composant se contente d'afficher le motif exact
 * que le serveur renvoie (`translateApiError`, un code -> une phrase, catalogue C-01).
 *
 * **Deux appels, pas un** (constaté en vérifiant cet écran dans un navigateur, contre la vraie
 * pile) : `POST /drivers/me/availability` (Odoo) ne décide que de l'autorisation -- ni
 * `services/odoo/addons/babana/controllers/driver.py` ni `ws/dispatch.ts` (service temps réel)
 * n'appliquent seuls l'un sans l'autre. L'insertion réelle dans le géo-index (le drapeau
 * `is_online` côté Redis, `driver/availability.ts::setOnline`) n'a lieu qu'au message
 * `availability.set` (C-02), envoyé ici une fois l'autorisation d'Odoo obtenue -- jamais avant
 * (un chauffeur refusé ne doit jamais apparaître disponible, même un instant), jamais à sa place
 * (l'appel HTTP seul ne fait rien apparaître dans le pool).
 */
export interface AvailabilityToggleProps {
  /**
   * Un chauffeur en course ne peut pas se mettre hors ligne depuis cet écran (L3-04, critère 2)
   * -- lu depuis `session.synced` (`activeRideState`) par l'écran appelant, jamais deviné ici :
   * ce composant ne porte aucun état de course.
   */
  inCourse: boolean;
  /** Le motif de refus est le solde insuffisant -- propose d'ouvrir l'écran « Solde » pour
   * demander une recharge (29 novembre : remplace l'accès à la remise de caisse, retirée avec
   * l'encaisse). Injecté plutôt que supposé : ce composant ne connaît pas la navigation. */
  onNavigateToWallet: () => void;
  /**
   * Quelque chose empêche le passage en ligne (1er décembre, `onlineReadiness.ts`) : hors ligne, le
   * curseur est remplacé par une piste grisée qui ouvre la liste des actions -- jamais un
   * glissement voué au refus. En ligne, il reste actif : se mettre hors ligne est toujours permis.
   */
  blocked?: boolean;
  onOpenChecklist?: () => void;
  /** Le serveur a refusé le passage en ligne : la liste de l'accueil était peut-être périmée,
   * l'appelant la relit (la barre rouge rattrape le refus). */
  onRefused?: () => void;
}

export function AvailabilityToggle({ inCourse, onNavigateToWallet, blocked = false, onOpenChecklist, onRefused }: AvailabilityToggleProps) {
  const styles = useStyles();
  // Repart de l'état réellement appliqué (la capture GPS suit la disponibilité, L6-05), jamais
  // de « hors ligne » par défaut : l'accueil est remonté après l'encaissement, et un chauffeur
  // toujours en ligne se croyait alors hors service.
  const [online, setOnline] = useState(() => locationTracker.isOnline());
  const [pending, setPending] = useState(false);
  const [refusalError, setRefusalError] = useState<ApiError | null>(null);
  const [networkError, setNetworkError] = useState(false);

  // La disponibilité peut changer sans cette bascule : le serveur met hors ligne un chauffeur
  // resté déconnecté au-delà de la période de grâce, et le lui dit à la reconnexion
  // (`session.synced`, appliqué par LocationTracker). L'affichage suit, sans rien redemander.
  useEffect(() => locationTracker.subscribeOnline(setOnline), []);

  const disabled = inCourse || pending;

  // 15 novembre : un selfie est demandé avant de passer en ligne -- pris ici même, puis la mise en
  // ligne repart d'elle-même.
  const [selfieBusy, setSelfieBusy] = useState(false);
  const [selfieError, setSelfieError] = useState<string | null>(null);
  async function takeSelfieThenGoOnline() {
    setSelfieError(null);
    setSelfieBusy(true);
    try {
      const outcome = await takeSelfie();
      if (outcome.kind === 'too-heavy') setSelfieError('La photo est trop lourde. Reprenez-la.');
      if (outcome.kind !== 'sent') return;
    } catch {
      setSelfieError("Le selfie n'a pas pu être envoyé. Réessayez.");
      return;
    } finally {
      setSelfieBusy(false);
    }
    await toggle();
  }

  async function toggle() {
    // Filet défensif : le `disabled` du curseur empêche déjà le geste réel d'atteindre `onConfirm`,
    // mais rien ne garantit qu'un appelant (ou un test) ne rappelle jamais cette fonction
    // directement pendant que l'interrupteur doit rester inerte (en course, ou une requête déjà
    // en vol) -- une bascule qui partirait quand même serait exactement ce que le critère 3
    // interdit.
    if (disabled) return;
    const next = !online;
    setPending(true);
    setRefusalError(null);
    setNetworkError(false);
    try {
      const response = (await apiClient.request('setAvailability', {
        body: { online: next },
      })) as http.SetAvailabilityResponse;
      // Odoo a autorisé -- applique réellement l'état côté service temps réel (voir le
      // commentaire de tête), et la capture GPS au même instant (L6-05) : jamais avant (un
      // chauffeur refusé ne doit jamais capturer sa position) ni en retard.
      applyAvailability(response.online);
      setOnline(response.online);
    } catch (error) {
      if (error instanceof ApiError) {
        setRefusalError(error);
        onRefused?.();
      } else {
        setNetworkError(true);
      }
    } finally {
      setPending(false);
    }
  }

  if (blocked && !online && !inCourse) {
    return (
      <Animated.View style={styles.container} layout={layout}>
        <Pressable
          testID="availability-blocked"
          accessibilityRole="button"
          accessibilityLabel="Commandes de courses indisponibles -- ouvrir la liste des problèmes à corriger"
          onPress={onOpenChecklist}
          style={({ pressed }) => [styles.blockedTrack, pressed ? styles.blockedPressed : null]}
        >
          <View style={styles.blockedKnob}>
            <Text style={styles.blockedArrow}>→</Text>
          </View>
          <View style={styles.blockedText}>
            <Text style={styles.blockedTitle} numberOfLines={1}>
              Commandes de courses indisponibles
            </Text>
            <Text style={styles.blockedAction} numberOfLines={1}>
              Corrigez les problèmes
            </Text>
          </View>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View style={styles.container} layout={layout}>
      {/* Un glissement, pas un appui : passer hors ligne par un effleurement de poche ferait
          disparaître le chauffeur du pool sans qu'il le sache. L'état courant est dans le libellé
          (« Hors ligne » / « En ligne ») et dans la teinte -- jamais la couleur seule. */}
      <SwipeButton
        testID="availability-toggle"
        labelTestID="availability-status"
        variant={online ? 'soft' : 'primary'}
        label={pending ? 'Mise à jour…' : online ? 'En ligne · glisser pour arrêter' : 'Hors ligne · glisser pour démarrer'}
        accessibilityLabel={online ? 'En ligne -- glisser pour se mettre hors ligne' : 'Hors ligne -- glisser pour se mettre en ligne'}
        disabled={disabled}
        onConfirm={toggle}
      />

      {refusalError ? (
        <Animated.View style={styles.refusal} testID="availability-refusal" entering={enterUp()} exiting={fadeOut}>
          <Text style={styles.refusalText}>{translateApiError(refusalError)}</Text>
          {refusalError.code === 'SELFIE_REQUIRED' ? (
            <Pressable
              testID="availability-take-selfie"
              accessibilityRole="button"
              disabled={selfieBusy}
              onPress={takeSelfieThenGoOnline}
              style={styles.actionButton}
            >
              <Text style={styles.actionButtonLabel}>{selfieBusy ? 'Envoi du selfie…' : 'Prendre mon selfie'}</Text>
            </Pressable>
          ) : null}
          {selfieError ? (
            <Text style={styles.refusalText} testID="availability-selfie-error">
              {selfieError}
            </Text>
          ) : null}
          {refusalError.code === 'INSUFFICIENT_BALANCE' ? (
            <Pressable
              testID="availability-go-to-wallet"
              accessibilityRole="button"
              onPress={onNavigateToWallet}
              style={styles.actionButton}
            >
              <Text style={styles.actionButtonLabel}>Recharger mon solde</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : null}

      {networkError ? (
        <Animated.Text style={styles.explanation} testID="availability-network-error" entering={enterUp()} exiting={fadeOut}>
          La mise à jour a échoué. Réessayez.
        </Animated.Text>
      ) : null}
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  // Pleine largeur du panneau du bas (HomeScreen) : le curseur a toute la place pour glisser.
  container: {
    alignSelf: 'stretch',
    gap: 8,
  },
  // Messages sous la bascule : un encart doux, jamais du texte nu.
  explanation: {
    borderRadius: radius.field,
    color: c.warningText,
    backgroundColor: c.warningSoft,
    textAlign: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  // Même gabarit que le curseur (SwipeButton, 56 dp) : la piste reste à sa place, grisée.
  blockedTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceMuted,
    padding: 4,
    gap: 12,
  },
  blockedPressed: {
    backgroundColor: c.border,
  },
  blockedKnob: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  blockedArrow: {
    color: c.muted,
    fontSize: 24,
    fontWeight: '600',
    marginTop: -2,
  },
  blockedText: {
    flex: 1,
    paddingRight: 12,
    alignItems: 'center',
  },
  blockedTitle: {
    color: c.muted,
    fontSize: 13,
  },
  blockedAction: {
    color: c.inkSoft,
    fontSize: 16,
    fontWeight: '700',
  },
  refusal: {
    borderRadius: radius.field,
    backgroundColor: c.dangerSoft,
    alignItems: 'center',
    gap: 8,
    padding: 12,
  },
  refusalText: {
    color: c.dangerText,
    textAlign: 'center',
  },
  actionButton: {
    ...buttonsOf(c).base,
    ...buttonsOf(c).md,
    ...buttonsOf(c).primary,
    ...buttonsOf(c).floating,
    minWidth: 200,
  },
  actionButtonLabel: {
    ...buttonLabelsOf(c).base,
    ...buttonLabelsOf(c).primary,
  },
}));
