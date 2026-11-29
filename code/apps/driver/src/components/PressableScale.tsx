import React from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type AnimatedProps } from 'react-native-reanimated';
import { SPRING } from '../motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style'> & {
  /** Un style, ou une fonction de l'état pressé comme pour `Pressable` -- l'enfoncement, lui, est
   * toujours celui du ressort. */
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  /** Animation d'entrée Reanimated (`popIn`, `enterUp`…). */
  entering?: AnimatedProps<PressableProps>['entering'];
  /** Échelle au doigt posé : 0,97 pour un bouton, plus fort pour une petite pastille. */
  pressedScale?: number;
};

/** Ce qui place l'élément dans son parent : porté par l'enveloppe quand il y a une animation
 * d'entrée, pour que l'entrée et l'enfoncement n'écrivent pas tous deux `transform`. */
const PLACEMENT_KEYS = ['position', 'top', 'left', 'right', 'bottom', 'zIndex', 'alignSelf', 'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical', 'flex'] as const;

function split(style: ViewStyle): { placement: ViewStyle; look: ViewStyle } {
  const placement: Record<string, unknown> = {};
  const look: Record<string, unknown> = { ...style };
  for (const key of PLACEMENT_KEYS) {
    if (key in look) {
      placement[key] = look[key];
      delete look[key];
    }
  }
  return { placement: placement as ViewStyle, look: look as ViewStyle };
}

/**
 * Le toucher qui répond (29 novembre) : l'élément s'enfonce légèrement sous le doigt et revient sur
 * un ressort. Remplace l'opacité réduite d'avant -- un retour lisible même en plein soleil, où un
 * changement d'opacité ne se voit pas.
 */
export function PressableScale({ style, entering, pressedScale = 0.97, onPressIn, onPressOut, disabled, ...props }: Props) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const resolved = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style) ?? {};
  const { placement, look } = entering ? split(resolved) : { placement: null, look: resolved };

  const pressable = (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(event) => {
        scale.value = withSpring(pressedScale, SPRING);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.value = withSpring(1, SPRING);
        onPressOut?.(event);
      }}
      style={[look, animated]}
    />
  );
  if (!entering) return pressable;
  return (
    <Animated.View style={placement} entering={entering}>
      {pressable}
    </Animated.View>
  );
}
