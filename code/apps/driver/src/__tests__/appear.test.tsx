import React, { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

// MOTION (22 décembre) : les entrées reviennent, par `Appear` (@babana/ui), sans qu'aucun élément
// ne dépende d'elles pour être visible (écran blanc du 4 décembre). `mockStall` simule une
// animation qui ne s'exécute pas ; `mockReduced`, un téléphone réglé sans animations.
let mockStall = false;
let mockReduced = false;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return {
    __esModule: true,
    ...actual,
    default: actual.default,
    useReducedMotion: () => mockReduced,
    withTiming: (toValue: number, config?: { duration?: number }, callback?: () => void) =>
      actual.withTiming(toValue, mockStall ? { ...config, duration: 1e9 } : config, callback),
  };
});

import { getAnimatedStyle } from 'react-native-reanimated';
import { Appear, APPEAR_BACKSTOP_MS, type AppearKind } from '@babana/ui';

type Style = { opacity?: number; transform?: unknown };
/** Le style animé courant d'un élément (`getAnimatedStyle` est typé d'après sa variante web, sans
 * argument ; sous Jest, c'est la variante native qui est chargée). */
const animatedStyle = (node: ReactTestInstance) => (getAnimatedStyle as unknown as (node: ReactTestInstance) => Style)(node);

const KINDS: AppearKind[] = ['up', 'fade', 'sheet', 'pop'];
/** Au-delà de l'échéance de toute entrée, cascade comprise. */
const AFTER_DEADLINE_MS = 2_000 + APPEAR_BACKSTOP_MS;

let mounts = 0;
function Child() {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <Text>Départ</Text>;
}

let renderer: ReactTestRenderer;
function mount(kind: AppearKind, index = 0) {
  act(() => {
    renderer = create(
      <Appear kind={kind} index={index} testID="appear" style={{ marginTop: 4 }}>
        <Child />
      </Appear>
    );
  });
}
function host(): ReactTestInstance {
  return renderer.root.findAll((node) => node.props.testID === 'appear' && typeof node.type === 'string')[0];
}
function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}
/** Les transformations en ligne sont des valeurs partagées : on lit leur valeur courante. */
function translateY(style: { transform?: unknown }): number {
  const transform = (style.transform ?? []) as Array<Record<string, number | { value: number }>>;
  const raw = transform.find((t) => 'translateY' in t)?.translateY ?? 0;
  return typeof raw === 'number' ? raw : raw.value;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockStall = false;
  mockReduced = false;
  mounts = 0;
});
afterEach(() => {
  act(() => renderer.unmount());
  jest.useRealTimers();
});

test.each(KINDS)("entrée « %s » : elle part d'un état visible, jamais transparent ni hors écran", (kind) => {
  mount(kind);
  const start = animatedStyle(host());
  expect(start.opacity).toBeGreaterThanOrEqual(0.5);
  expect(Math.abs(translateY(start))).toBeLessThanOrEqual(40);
});

test.each(KINDS)('entrée « %s » : elle arrive à son état final, sans remonter ses enfants', (kind) => {
  mount(kind, 3);
  advance(AFTER_DEADLINE_MS);
  const end = animatedStyle(host());
  expect(end.opacity).toBe(1);
  expect(translateY(end)).toBe(0);
  expect(mounts).toBe(1);
});

test.each(KINDS)("entrée « %s » : animation qui ne s'exécute pas -- passé l'échéance, l'élément est rendu dans son état final", (kind) => {
  mockStall = true;
  mount(kind, 2);
  advance(AFTER_DEADLINE_MS);
  const style = StyleSheet.flatten(host().props.style);
  expect(style.opacity ?? 1).toBe(1);
  expect(style.transform).toBeUndefined();
  expect(style.marginTop).toBe(4);
  // Rendu à nouveau sans Reanimated : les enfants sont remontés une fois, et le texte est là.
  expect(mounts).toBe(2);
  expect(renderer.root.findByType(Text).props.children).toBe('Départ');
});

test.each(KINDS)('entrée « %s » : téléphone réglé sans animations -- état final dès le premier rendu', (kind) => {
  mockReduced = true;
  mount(kind);
  const style = StyleSheet.flatten(host().props.style);
  expect(style.opacity ?? 1).toBe(1);
  expect(style.transform).toBeUndefined();
  advance(AFTER_DEADLINE_MS);
  expect(mounts).toBe(1);
});

test("entrées imbriquées, animation qui ne s'exécute pas : l'entrée intérieure n'ajoute pas sa propre échéance", () => {
  mockStall = true;
  act(() => {
    renderer = create(
      <Appear testID="appear">
        <Appear index={6} testID="inner">
          <Child />
        </Appear>
      </Appear>
    );
  });
  // L'échéance de l'entrée extérieure (rang 0), pas celle de l'intérieure (rang 6) en plus.
  advance(360 + APPEAR_BACKSTOP_MS + 1);
  const inner = renderer.root.findAll((node) => node.props.testID === 'inner' && typeof node.type === 'string')[0]!;
  const style = StyleSheet.flatten(inner.props.style) ?? {};
  expect(style.opacity ?? 1).toBe(1);
  expect(style.transform).toBeUndefined();
});

test("une entrée retirée avant son échéance ne déclenche rien après coup", () => {
  mockStall = true;
  mount('up');
  act(() => renderer.unmount());
  const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  advance(AFTER_DEADLINE_MS);
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
  mount('up');
});
