import React from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SPRING } from '../motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style'> & {
  /** Un style, ou une fonction de l'état pressé comme pour `Pressable` -- l'enfoncement, lui, est
   * toujours celui du ressort. */
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  /** Échelle au doigt posé : 0,97 pour un bouton, plus fort pour une petite pastille. */
  pressedScale?: number;
};

/**
 * Le toucher qui répond (29 novembre) : l'élément s'enfonce légèrement sous le doigt et revient sur
 * un ressort. Remplace l'opacité réduite d'avant -- un retour lisible même en plein soleil, où un
 * changement d'opacité ne se voit pas.
 */
export function PressableScale({ style, pressedScale = 0.97, onPressIn, onPressOut, disabled, ...props }: Props) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const resolved = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style) ?? {};

  return (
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
      style={[resolved, animated]}
    />
  );
}
