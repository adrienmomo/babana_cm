import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';

const mockRequest = jest.fn();
jest.mock('../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

import {
  _resetOnlineReadinessForTests,
  getOnlineReadiness,
  readDeviceBlockers,
  refreshOnlineReadiness,
  resolveDeviceBlocker,
} from '../onlineReadiness';

const FINE = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
const BACKGROUND = PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION;

/** Un téléphone Android : localisation activée ou non, permissions accordées ou non. */
function androidPhone({
  version = 34,
  locationEnabled = true,
  granted = [FINE, BACKGROUND] as string[],
}: { version?: number; locationEnabled?: boolean; granted?: string[] } = {}) {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
  (NativeModules as Record<string, unknown>).BabanaOnlineService = {
    isLocationEnabled: jest.fn().mockResolvedValue(locationEnabled),
  };
  jest.spyOn(PermissionsAndroid, 'check').mockImplementation(async (permission) => granted.includes(permission));
}

beforeEach(() => {
  _resetOnlineReadinessForTests();
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ online: false, blockers: [] });
});

afterEach(() => {
  jest.restoreAllMocks();
  delete (NativeModules as Record<string, unknown>).BabanaOnlineService;
  delete (NativeModules as Record<string, unknown>).BabanaLocationSettings;
});

describe('onlineReadiness (1er décembre)', () => {
  describe('motifs du téléphone', () => {
    it('tout est accordé et la localisation activée : aucun motif', async () => {
      androidPhone();
      await expect(readDeviceBlockers()).resolves.toEqual([]);
    });

    it('localisation coupée', async () => {
      androidPhone({ locationEnabled: false });
      await expect(readDeviceBlockers()).resolves.toEqual(['LOCATION_DISABLED']);
    });

    it("position en arrière-plan refusée (« Seulement pendant l'utilisation »)", async () => {
      androidPhone({ granted: [FINE] });
      await expect(readDeviceBlockers()).resolves.toEqual(['BACKGROUND_LOCATION_PERMISSION']);
    });

    it("position refusée : l'arrière-plan l'est aussi, dans l'ordre où les régler", async () => {
      androidPhone({ locationEnabled: false, granted: [] });
      await expect(readDeviceBlockers()).resolves.toEqual(['LOCATION_DISABLED', 'LOCATION_PERMISSION', 'BACKGROUND_LOCATION_PERMISSION']);
    });

    it("avant Android 10, aucune permission d'arrière-plan distincte n'est exigée", async () => {
      androidPhone({ version: 28, granted: [FINE] });
      await expect(readDeviceBlockers()).resolves.toEqual([]);
    });

    it('hors Android, rien n’est inventé', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      await expect(readDeviceBlockers()).resolves.toEqual([]);
    });
  });

  describe('liste réunie', () => {
    it('le téléphone d’abord, puis les motifs du serveur, avec leur message', async () => {
      androidPhone({ granted: [FINE] });
      mockRequest.mockResolvedValue({ online: false, blockers: [{ code: 'SELFIE_REQUIRED', message: 'Prenez un selfie.' }] });

      await refreshOnlineReadiness();

      expect(mockRequest).toHaveBeenCalledWith('getAvailability');
      expect(getOnlineReadiness().blockers).toEqual([
        { source: 'device', code: 'BACKGROUND_LOCATION_PERMISSION' },
        { source: 'server', code: 'SELFIE_REQUIRED', message: 'Prenez un selfie.' },
      ]);
    });

    it('hors connexion, la dernière liste du serveur reste', async () => {
      androidPhone();
      mockRequest.mockResolvedValue({ online: false, blockers: [{ code: 'INSUFFICIENT_BALANCE', message: 'Solde épuisé.' }] });
      await refreshOnlineReadiness();

      mockRequest.mockRejectedValue(new Error('hors connexion'));
      await refreshOnlineReadiness();

      expect(getOnlineReadiness().blockers).toEqual([{ source: 'server', code: 'INSUFFICIENT_BALANCE', message: 'Solde épuisé.' }]);
    });
  });

  describe('régler un motif du téléphone', () => {
    // Localisation en un geste (10 décembre) : la fenêtre des services Google, sans quitter l'app.
    function locationDialog(outcome: 'enabled' | 'denied' | 'unavailable') {
      const requestEnable = jest.fn().mockResolvedValue(outcome);
      (NativeModules as Record<string, unknown>).BabanaLocationSettings = { requestEnable };
      return requestEnable;
    }

    it('localisation coupée : la fenêtre « activer » des services Google, sans passer par les réglages', async () => {
      androidPhone({ locationEnabled: false });
      const requestEnable = locationDialog('enabled');
      const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue();

      await resolveDeviceBlocker('LOCATION_DISABLED');

      expect(requestEnable).toHaveBeenCalledTimes(1);
      expect(sendIntent).not.toHaveBeenCalled();
    });

    it('fenêtre refusée : le chauffeur reste où il est, aucun réglage ouvert', async () => {
      androidPhone({ locationEnabled: false });
      locationDialog('denied');
      const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue();

      await resolveDeviceBlocker('LOCATION_DISABLED');

      expect(sendIntent).not.toHaveBeenCalled();
    });

    it('aucune fenêtre possible (pas de services Google) : ouvre les réglages de localisation', async () => {
      androidPhone({ locationEnabled: false });
      locationDialog('unavailable');
      const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue();

      await resolveDeviceBlocker('LOCATION_DISABLED');

      expect(sendIntent).toHaveBeenCalledWith('android.settings.LOCATION_SOURCE_SETTINGS');
    });

    it('module natif absent (ancienne version installée) : ouvre les réglages de localisation', async () => {
      androidPhone({ locationEnabled: false });
      const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue();
      await resolveDeviceBlocker('LOCATION_DISABLED');
      expect(sendIntent).toHaveBeenCalledWith('android.settings.LOCATION_SOURCE_SETTINGS');
    });

    it("arrière-plan : la fenêtre système d'Android, sans redemander le premier plan déjà accordé", async () => {
      androidPhone({ granted: [FINE] });
      const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
      const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

      await resolveDeviceBlocker('BACKGROUND_LOCATION_PERMISSION');

      expect(request.mock.calls).toEqual([[BACKGROUND]]);
      expect(openSettings).not.toHaveBeenCalled();
    });

    it("arrière-plan sans premier plan : le premier plan d'abord, puis l'arrière-plan", async () => {
      androidPhone({ granted: [] });
      const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);

      await resolveDeviceBlocker('BACKGROUND_LOCATION_PERMISSION');

      expect(request.mock.calls).toEqual([[FINE], [BACKGROUND]]);
    });

    it('refus définitif : les réglages de l’app, la seule porte qui reste', async () => {
      androidPhone({ granted: [] });
      jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
      const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

      await resolveDeviceBlocker('LOCATION_PERMISSION');

      expect(openSettings).toHaveBeenCalledTimes(1);
    });
  });
});
