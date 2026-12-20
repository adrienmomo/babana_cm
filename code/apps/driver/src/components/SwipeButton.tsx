import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { makeStyles, radius, shadow, useButtonLabels, useButtons } from '../theme';
import { DURATION, EASE_OUT, SPRING } from '../motion';
import { t, useLocale } from '@babana/i18n';

/**
 * « Glisser pour … » : l'action principale d'une course (Sur place, Commencer, Terminer). Un
 * glissement complet est bien plus difficile à déclencher par erreur qu'un appui -- en roulant,
 * avec des gants, ou par un double appui qui tomberait sur le bouton suivant -- et se fait sans
 * regarder l'écran. Même geste que les grandes apps de VTC.
 *
 * Le doigt est suivi par `PanResponder` ; le curseur, la traînée qui le suit et le retour sur
 * ressort sont animés par Reanimated, sur le fil de l'interface (29 novembre) -- un ressort piloté
 * par le JavaScript saccadait dès que la carte travaillait. Au repos, le curseur esquisse le geste
 * attendu toutes les quelques secondes. Un lecteur d'écran ne glisse pas -- l'action
 * d'accessibilité `activate` confirme directement.
 */
export interface SwipeButtonProps {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  testID?: string;
  labelTestID?: string;
  accessibilityLabel?: string;
  /** `primary` (vert plein) : l'action principale du moment. `soft` (vert pâle) : un état déjà en
   * cours qu'on peut arrêter -- « En ligne · glisser pour arrêter ». */
  variant?: 'primary' | 'soft';
}

const KNOB_SIZE = 48;
const TRACK_PADDING = 4;
/** L'esquisse du geste se joue quelques fois, puis s'arrête : assez pour apprendre, sans animer
 * l'écran indéfiniment (batterie, et une animation sans fin noie les minuteries des tests). */
const HINT_REPEATS = 3;
/** Part de la course du curseur à atteindre pour confirmer -- le reste revient en place. */
export const SWIPE_CONFIRM_RATIO = 0.85;

/** Le glissement `dx` (px) suffit-il, sur une piste de `trackWidth` px, à confirmer ? */
export function isSwipeConfirmed(dx: number, trackWidth: number): boolean {
  const travel = trackWidth - KNOB_SIZE - TRACK_PADDING * 2;
  if (travel <= 0) return false;
  return dx >= travel * SWIPE_CONFIRM_RATIO;
}

export function SwipeButton({
  label,
  onConfirm,
  disabled = false,
  testID,
  labelTestID,
  accessibilityLabel,
  variant = 'primary',
}: SwipeButtonProps) {
  const buttonLabels = useButtonLabels();
  const buttons = useButtons();
  const styles = useStyles();
  useLocale();
  const [trackWidth, setTrackWidth] = useState(0);
  const offset = useSharedValue(0);
  const travel = useSharedValue(1);
  // Lus par le PanResponder, créé une seule fois.
  const latest = useRef({ trackWidth: 0, disabled, onConfirm });
  latest.current = { trackWidth, disabled, onConfirm };

  // Au repos, le curseur esquisse le geste (quelques pixels vers la droite) : on comprend qu'il
  // se glisse sans avoir à lire. Jamais quand le bouton est désactivé.
  useEffect(() => {
    if (disabled) {
      offset.value = withSpring(0, SPRING);
      return;
    }
    offset.value = withDelay(
      1600,
      withRepeat(
        withSequence(
          withTiming(10, { duration: 260, easing: EASE_OUT }),
          withSpring(0, SPRING),
          withDelay(2600, withTiming(0, { duration: 1 }))
        ),
        HINT_REPEATS
      )
    );
    return () => cancelAnimation(offset);
  }, [disabled, offset]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !latest.current.disabled,
        onMoveShouldSetPanResponder: (_e, g) => !latest.current.disabled && Math.abs(g.dx) > 4,
        onPanResponderGrant: () => cancelAnimation(offset),
        onPanResponderMove: (_e, g) => {
          const max = Math.max(0, latest.current.trackWidth - KNOB_SIZE - TRACK_PADDING * 2);
          offset.value = Math.min(Math.max(0, g.dx), max);
        },
        onPanResponderRelease: (_e, g) => {
          const max = Math.max(0, latest.current.trackWidth - KNOB_SIZE - TRACK_PADDING * 2);
          if (isSwipeConfirmed(g.dx, latest.current.trackWidth)) {
            latest.current.onConfirm();
            // Le curseur va au bout, s'y pose le temps d'un regard, puis revient.
            offset.value = withSequence(withTiming(max, { duration: DURATION.press }), withDelay(450, withSpring(0, SPRING)));
          } else {
            offset.value = withSpring(0, SPRING);
          }
        },
        onPanResponderTerminate: () => {
          offset.value = withSpring(0, SPRING);
        },
      }),
    [offset]
  );

  useEffect(() => {
    travel.value = Math.max(1, trackWidth - KNOB_SIZE - TRACK_PADDING * 2);
  }, [trackWidth, travel]);

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));
  const trailStyle = useAnimatedStyle(() => ({
    width: offset.value + KNOB_SIZE + TRACK_PADDING,
  }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(offset.value, [0, travel.value * 0.6], [1, 0], 'clamp'),
    transform: [
      {
        translateX: interpolate(offset.value, [0, travel.value], [0, 18], 'clamp'),
      },
    ],
  }));

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={t('Glissez vers la droite pour confirmer')}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'activate' && !disabled) onConfirm();
      }}
      onLayout={(event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width)}
      style={[
        buttons.base,
        buttons.lg,
        variant === 'soft' ? buttons.brandSoft : buttons.primary,
        variant === 'soft' ? null : buttons.floating,
        styles.track,
        disabled ? buttons.disabled : null,
      ]}
    >
      {/* Traînée derrière le curseur : la piste se remplit à mesure qu'on glisse. */}
      <Animated.View pointerEvents="none" style={[styles.trail, variant === 'soft' ? styles.trailSoft : null, trailStyle]} />
      <Animated.Text
        testID={labelTestID}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[buttonLabels.lg, variant === 'soft' ? buttonLabels.brand : buttonLabels.primary, styles.label, labelStyle]}
      >
        {label}
      </Animated.Text>
      <Animated.View
        {...responder.panHandlers}
        style={[styles.knob, variant === 'soft' ? styles.knobSoft : null, knobStyle]}
        testID={testID ? `${testID}-knob` : undefined}
      >
        <Text style={styles.chevron}>›</Text>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  track: {
    alignSelf: 'stretch',
    paddingHorizontal: 0,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  trail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radius.pill,
    backgroundColor: c.brandPressed,
  },
  trailSoft: {
    backgroundColor: c.brandBorder,
  },
  // Le curseur n'occupe que la gauche : le libellé prend le reste, sur une seule ligne.
  label: {
    paddingLeft: KNOB_SIZE + 12,
    paddingRight: 16,
    textAlign: 'center',
  },
  knob: {
    position: 'absolute',
    left: TRACK_PADDING,
    top: TRACK_PADDING - 1,
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Sur la piste pâle, le curseur blanc a besoin d'un contour et d'une ombre pour se détacher.
  knobSoft: {
    borderWidth: 1,
    borderColor: c.brandBorder,
    ...shadow,
  },
  chevron: {
    color: c.brand,
    fontSize: 30,
    fontWeight: '700',
    marginTop: -4,
  },
}));
