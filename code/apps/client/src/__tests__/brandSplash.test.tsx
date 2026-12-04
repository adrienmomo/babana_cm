import React from 'react';
import { act, create } from 'react-test-renderer';

// Écran blanc (4 décembre) : le splash est un voile opaque posé sur toute l'app, retiré seulement
// par le rappel de fin de son fondu. Animations du système coupées, une animation peut ne jamais
// rendre la main -- le voile restait, l'app restait blanche. Ici, aucun fondu ne rappelle jamais sa fin.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, default: actual.default, withTiming: (toValue: number, config?: object) => actual.withTiming(toValue, config) };
});

import { BrandSplash } from '../components/BrandSplash';

test("le splash se retire même si son fondu ne rend jamais la main", () => {
  jest.useFakeTimers();
  const onDone = jest.fn();
  const renderer = create(<BrandSplash ready={false} onDone={onDone} />);
  act(() => renderer.update(<BrandSplash ready onDone={onDone} />));
  act(() => {
    jest.advanceTimersByTime(5_000);
  });
  expect(onDone).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
  jest.useRealTimers();
});
