import React from 'react';
import { Linking } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// L'alerte Babana a ses propres tests (EmergencyButton.test.tsx) : ici, seulement sa présence.
jest.mock('../EmergencyButton', () => {
  const { View } = jest.requireActual('react-native');
  return { EmergencyButton: () => <View testID="emergency-button" /> };
});

import { SecurityCenter } from '../SecurityCenter';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
});

const has = (root: ReactTestRenderer, testID: string) =>
  root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID).length > 0;

async function render(rideId: string | null = null) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<SecurityCenter rideId={rideId} getPosition={async () => null} />);
  });
  roots.push(root);
  return root;
}

async function press(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    root.root.findByProps({ testID }).props.onPress();
  });
}

describe('SecurityCenter (28 novembre)', () => {
  it('fermé au départ ; le bouton ouvre la feuille « Centre de sécurité »', async () => {
    const root = await render();
    expect(has(root, 'security-sheet')).toBe(false);
    await press(root, 'security-button');
    expect(has(root, 'security-sheet')).toBe(true);
  });

  it('« Appeler le 117 » ouvre le composeur sur le numéro configuré, et referme la feuille', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const root = await render();
    await press(root, 'security-button');
    await press(root, 'security-call-police');
    expect(openURL).toHaveBeenCalledWith('tel:117');
    expect(has(root, 'security-sheet')).toBe(false);
    openURL.mockRestore();
  });

  it('au repos, pas d’alerte Babana ; en course, l’alerte est là', async () => {
    const idle = await render(null);
    await press(idle, 'security-button');
    expect(has(idle, 'emergency-button')).toBe(false);

    const inRide = await render('ride-1');
    await press(inRide, 'security-button');
    expect(has(inRide, 'emergency-button')).toBe(true);
  });

  it('✕ referme la feuille', async () => {
    const root = await render();
    await press(root, 'security-button');
    await press(root, 'security-close');
    expect(has(root, 'security-sheet')).toBe(false);
  });
});
