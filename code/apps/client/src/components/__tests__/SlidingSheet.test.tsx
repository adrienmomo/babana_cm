import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SHEET_BACKSTOP_MS, SlidingSheet } from '@babana/ui';

// Feuilles qu'on baisse (27 décembre), sur `@gorhom/bottom-sheet`. La bibliothèque est simulée
// (`jest.setup.js`) : ses rappels (`onChange`, `onAnimate`) sont joués à la main, ses ordres
// (`snapToIndex`) sont observés.
// Téléphone sans animations : même simulation que `appear.test.tsx`.
let mockReduced = false;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, default: actual.default, useReducedMotion: () => mockReduced };
});
const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
let snap: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  snap = jest.spyOn(BottomSheet.prototype, 'snapToIndex');
  mockReduced = false;
});
afterEach(() => {
  snap.mockRestore();
  jest.useRealTimers();
});

const onCover = jest.fn();
function sheet(openKey?: string) {
  return (
    <SlidingSheet testID="sheet" openKey={openKey} onCover={onCover} peek={<Text>Où allez-vous ?</Text>}>
      <Text>Adresses</Text>
    </SlidingSheet>
  );
}

async function render(openKey?: string): Promise<ReactTestRenderer> {
  onCover.mockClear();
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(sheet(openKey));
  });
  return root;
}

const byID = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const all = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id);
const library = (root: ReactTestRenderer) => root.root.findByType(BottomSheet);
const expanded = (root: ReactTestRenderer) => byID(root, 'sheet-handle').props.accessibilityState.expanded;
function renderedHandle(root: ReactTestRenderer) {
  // La poignée est rendue par la bibliothèque (`handleComponent`) : le test la rend lui-même.
  const Handle = library(root).props.handleComponent;
  let handle!: ReactTestRenderer;
  act(() => {
    handle = create(<Handle />);
  });
  return handle.root.find((n) => n.props.testID === 'sheet-handle' && typeof n.type !== 'string');
}
/** La bibliothèque a posé la feuille à l'index donné, `position` px sous le haut du conteneur. */
async function settle(root: ReactTestRenderer, index: number, position: number) {
  await act(async () => {
    library(root).props.animatedIndex.value = index;
    library(root).props.onChange(index, position);
  });
}
async function measure(root: ReactTestRenderer, height: number) {
  const frame = root.root.find((n) => n.props.pointerEvents === 'box-none' && typeof n.props.onLayout === 'function');
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } }));
}

describe('SlidingSheet (27 décembre, @gorhom/bottom-sheet)', () => {
  it('posée d’emblée, ouverte, sans animation d’entrée : rien n’est caché au départ', async () => {
    const root = await render();
    const props = library(root).props;
    expect(props.index).toBe(1);
    expect(props.animateOnMount).toBe(false);
    expect(props.enableDynamicSizing).toBe(true);
    expect(props.enablePanDownToClose).toBe(false);
    expect(byID(root, 'sheet-body').props.importantForAccessibility).toBe('auto');
  });

  it('baissée, le reste sort du lecteur d’écran ; le haut gardé reste affiché', async () => {
    const root = await render();
    await settle(root, 0, 600);
    expect(byID(root, 'sheet-body').props.importantForAccessibility).toBe('no-hide-descendants');
    expect(renderedHandle(root).props.accessibilityLabel).toBe('Agrandir le panneau');
  });

  it('la poignée bascule : ouverte, elle baisse ; baissée, elle remonte', async () => {
    const root = await render();
    await settle(root, 1, 300);
    const handle = renderedHandle(root);
    act(() => handle.props.onPress());
    expect(snap).toHaveBeenLastCalledWith(0);
    await settle(root, 0, 600);
    const again = renderedHandle(root);
    act(() => again.props.onPress());
    expect(snap).toHaveBeenLastCalledWith(1);
  });

  it('l’action du lecteur d’écran bascule aussi', async () => {
    const root = await render();
    await settle(root, 1, 300);
    const handle = renderedHandle(root);
    act(() => handle.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
    expect(snap).toHaveBeenLastCalledWith(0);
  });

  it('une nouvelle étape (`openKey`) la rouvre ; la même étape, non', async () => {
    const root = await render('approach');
    await settle(root, 0, 600);
    snap.mockClear();
    await act(async () => root.update(sheet('approach')));
    expect(snap).not.toHaveBeenCalled();
    await act(async () => root.update(sheet('arrived')));
    expect(snap).toHaveBeenLastCalledWith(1);
  });

  it('la hauteur couverte suit la feuille, dès le départ de chaque mouvement', async () => {
    const root = await render();
    await measure(root, 800);
    await settle(root, 1, 350);
    expect(onCover).toHaveBeenLastCalledWith(450);
    await act(async () => library(root).props.onAnimate(1, 0, 350, 680));
    expect(onCover).toHaveBeenLastCalledWith(120);
  });

  it('échéance : une feuille qui n’a pas pris sa place est remplacée par la feuille simple', async () => {
    const root = await render();
    expect(all(root, 'sheet-static')).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(SHEET_BACKSTOP_MS + 10);
    });
    expect(all(root, 'sheet-static').length).toBeGreaterThan(0);
    expect(root.root.findAllByType(BottomSheet)).toHaveLength(0);
  });

  it('une feuille posée à temps garde la bibliothèque', async () => {
    const root = await render();
    await settle(root, 1, 300);
    await act(async () => {
      jest.advanceTimersByTime(SHEET_BACKSTOP_MS + 10);
    });
    expect(all(root, 'sheet-static')).toHaveLength(0);
    expect(root.root.findAllByType(BottomSheet)).toHaveLength(1);
  });

  describe('téléphone sans animations', () => {
    beforeEach(() => {
      mockReduced = true;
    });

    it('une feuille simple, sans la bibliothèque, ouverte, qui dit ce qu’elle couvre', async () => {
      const root = await render();
      expect(root.root.findAllByType(BottomSheet)).toHaveLength(0);
      expect(all(root, 'sheet-static').length).toBeGreaterThan(0);
      const plain = root.root.find((n) => n.props.testID === 'sheet' && typeof n.props.onLayout === 'function');
      await act(async () => plain.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 420 } } }));
      expect(onCover).toHaveBeenLastCalledWith(420);
      expect(all(root, 'sheet-body').length).toBeGreaterThan(0);
    });

    it('la poignée la baisse et la remonte d’un appui, sans mouvement ; une nouvelle étape la rouvre', async () => {
      const root = await render('approach');
      await act(async () => byID(root, 'sheet-handle').props.onPress());
      expect(expanded(root)).toBe(false);
      expect(all(root, 'sheet-body')).toHaveLength(0);
      expect(root.root.findAllByType(Text).map((n) => n.props.children)).toContain('Où allez-vous ?');
      await act(async () => root.update(sheet('arrived')));
      expect(expanded(root)).toBe(true);
    });
  });

  // 27 décembre (accueil du Chauffeur) : le haut gardé en bas de la feuille. Le reste vient avant
  // lui, et c'est lui qui s'efface feuille baissée.
  describe('partie gardée en bas (`peekPlacement="bottom"`)', () => {
    const bottomSheet = () => (
      <SlidingSheet testID="sheet" peekPlacement="bottom" onCover={onCover} peek={<Text>Bascule</Text>}>
        <Text>Priorité</Text>
      </SlidingSheet>
    );
    const order = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => n.props.children);

    it('le reste au-dessus, la partie gardée en bas ; la position baissée ne compte que cette partie', async () => {
      let root!: ReactTestRenderer;
      await act(async () => {
        root = create(bottomSheet());
      });
      expect(order(root)).toEqual(['Priorité', 'Bascule']);
      const peekBlock = root.root.find((n) => typeof n.props.onLayout === 'function' && n.findAllByType(Text).length === 1 && n.findByType(Text).props.children === 'Bascule');
      await act(async () => peekBlock.props.onLayout({ nativeEvent: { layout: { x: 0, y: 90, width: 360, height: 64 } } }));
      // La poignée (24), le bloc (64) et l'espacement (10) -- jamais les 90 px du reste au-dessus.
      expect(library(root).props.snapPoints).toEqual([98]);
    });

    it('feuille simple : le reste au-dessus, effacé d’un appui, la partie gardée reste', async () => {
      mockReduced = true;
      let root!: ReactTestRenderer;
      await act(async () => {
        root = create(bottomSheet());
      });
      expect(order(root)).toEqual(['Priorité', 'Bascule']);
      await act(async () => byID(root, 'sheet-handle').props.onPress());
      expect(order(root)).toEqual(['Bascule']);
    });
  });
});
