import React from 'react';
import { Keyboard, Platform, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBarTint, SystemBarsFrame } from '../src/SystemBarsFrame';

// 18 décembre : Android 15+ dessine l'app sous les barres système (edge-to-edge). Marges d'un
// téléphone à boutons de navigation : barre d'état 24, barre de navigation 48, encoche à gauche.
const PHONE_INSETS = { top: 24, bottom: 48, left: 12, right: 0 };

function InsetsProbe() {
  const insets = useSafeAreaInsets();
  return <Text>{`insets ${insets.top} ${insets.bottom} ${insets.left} ${insets.right}`}</Text>;
}

async function render(children: React.ReactNode): Promise<ReactTestRenderer> {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(
      <SafeAreaInsetsContext.Provider value={PHONE_INSETS}>
        <SystemBarsFrame color="#F5F5F5">{children}</SystemBarsFrame>
      </SafeAreaInsetsContext.Provider>
    );
  });
  return root;
}

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

const frameStyle = (root: ReactTestRenderer) => flat(root.root.findByProps({ testID: 'system-bars-frame' }).props.style);
const statusArea = (root: ReactTestRenderer) => flat(root.root.findByProps({ testID: 'system-bars-status-area' }).props.style);

describe('SystemBarsFrame -- barres système (edge-to-edge, 18 décembre)', () => {
  it('garde le contenu hors des barres : zone de barre d’état en haut, marges en bas et sur les côtés', async () => {
    const root = await render(<Text>écran</Text>);

    expect(statusArea(root)).toMatchObject({ height: 24, backgroundColor: '#F5F5F5' });
    expect(frameStyle(root)).toMatchObject({ paddingBottom: 48, paddingLeft: 12, paddingRight: 0, backgroundColor: '#F5F5F5' });
  });

  it('les écrans voient des marges nulles : un en-tête ne les ajoute pas une seconde fois', async () => {
    const root = await render(<InsetsProbe />);

    expect(root.root.findByType(Text).props.children).toBe('insets 0 0 0 0');
  });

  it('un écran peut teindre la zone de la barre d’état tant qu’il est affiché', async () => {
    const root = await render(<StatusBarTint color="#D92D20" />);
    expect(statusArea(root).backgroundColor).toBe('#D92D20');

    await act(async () => {
      root.update(
        <SafeAreaInsetsContext.Provider value={PHONE_INSETS}>
          <SystemBarsFrame color="#F5F5F5">{null}</SystemBarsFrame>
        </SafeAreaInsetsContext.Provider>
      );
    });
    expect(statusArea(root).backgroundColor).toBe('#F5F5F5');
  });

  describe('clavier (Android, edge-to-edge) : la fenêtre ne rétrécit plus, le cadre le fait', () => {
    const listeners: Record<string, (event: { endCoordinates: { height: number } }) => void> = {};

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
      jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: never) => {
        listeners[event] = listener;
        return { remove: () => delete listeners[event] };
      }) as never);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('le contenu remonte au-dessus du clavier, puis redescend quand il se ferme', async () => {
      const root = await render(<Text>écran</Text>);

      await act(async () => {
        listeners.keyboardDidShow({ endCoordinates: { height: 300 } });
      });
      expect(frameStyle(root).paddingBottom).toBe(48 + 300);

      await act(async () => {
        listeners.keyboardDidHide({ endCoordinates: { height: 0 } });
      });
      expect(frameStyle(root).paddingBottom).toBe(48);
    });
  });
});
