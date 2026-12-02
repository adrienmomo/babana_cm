import { PermissionsAndroid, Platform } from 'react-native';
import { blockerLine } from '../onlineBlockerActions';
import { ensureBackgroundPermission } from '../location/permissions';

/**
 * Divulgation de la position en arrière-plan (PLAY-STORE, 2 décembre) : la règle Google Play exige,
 * avant la fenêtre système, un texte dans l'app qui dit que la position est collectée, à quoi elle
 * sert, et que la collecte a lieu app fermée ou en arrière-plan. Les deux chemins qui demandent la
 * permission montrent ce texte : la ligne « Pour passer en ligne », et la justification système.
 */
function assertProminentDisclosure(text: string): void {
  expect(text).toMatch(/collecte votre position/);
  expect(text).toMatch(/courses proches/);
  expect(text).toMatch(/fermée ou en arrière-plan/);
  expect(text).toMatch(/tant que vous êtes en ligne/);
}

describe('divulgation de la position en arrière-plan', () => {
  const ORIGINAL_OS = Platform.OS;

  afterEach(() => {
    jest.restoreAllMocks();
    Platform.OS = ORIGINAL_OS;
  });

  test('la ligne « Pour passer en ligne » porte la divulgation complète', () => {
    const line = blockerLine({ source: 'device', code: 'BACKGROUND_LOCATION_PERMISSION' });
    assertProminentDisclosure(line.detail);
  });

  test('la justification de la demande système porte la même divulgation', async () => {
    Platform.OS = 'android';
    const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);

    await ensureBackgroundPermission();

    const rationale = request.mock.calls[0]?.[1];
    expect(rationale).toBeDefined();
    assertProminentDisclosure(rationale?.message ?? '');
  });
});
