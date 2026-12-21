import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '@babana/api-client';
import type { http } from '@babana/contracts';

let mockUser: AuthUser | null = null;
// Le profil relit `GET /me` à l'ouverture (la note bouge après chaque course) ; par défaut, le
// serveur renvoie le même profil que la session.
const mockRefreshUser = jest.fn();
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  authClient: { getUser: () => mockUser, refreshUser: (...args: unknown[]) => mockRefreshUser(...args) },
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

const mockUpload = jest.fn();
jest.mock('../../onboarding', () => ({
  documentUploader: { upload: (...args: unknown[]) => mockUpload(...args) },
}));
const mockPick = jest.fn();
jest.mock('../onboarding/imageSource', () => ({
  defaultImageSource: { pick: (...args: unknown[]) => mockPick(...args) },
}));

const mockSignOutDriver = jest.fn();
jest.mock('../../signOut', () => ({
  signOutDriver: () => mockSignOutDriver(),
}));

// « Résolution de problèmes » (20 décembre) : le nombre de ce qui bloque le passage en ligne.
let mockBlockers: unknown[] = [];
jest.mock('../../useOnlineReadiness', () => ({ useOnlineReadiness: () => ({ blockers: mockBlockers }) }));

import { AccountScreen } from '../AccountScreen';

const EMMANUEL: AuthUser = {
  id: 'd1',
  role: 'driver',
  displayName: 'Emmanuel Ebongue',
  photoUrl: null,
  phoneVerified: true,
  rating: { average: null, count: 0 },
  driverStatus: 'approved',
  driverRejectionReason: null,
};

const PRIORITY: http.DriverPriority = {
  total: 112, max: 120, ridePoints: 92, ridePointsMax: 100, newDriverPoints: 10, newDriverPointsMax: 10,
  newDriverUntil: '2026-12-17T20:06:53Z', starPoints: 10, starPointsMax: 10,
};

function doc(overrides: Partial<http.DriverDocument>): http.DriverDocument {
  return {
    id: 1,
    documentType: 'license',
    verificationStatus: 'verified',
    rejectionReason: null,
    expiresOn: '2027-03-12',
    uploadedAt: '2026-09-01T10:00:00Z',
    ...overrides,
  };
}

type Options = { headerRight?: () => React.ReactElement };

function fakeNavigation() {
  const options: Options = {};
  return {
    navigate: jest.fn(),
    addListener: jest.fn(() => () => undefined),
    setOptions: jest.fn((next: Options) => Object.assign(options, next)),
    options,
  };
}

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
  mockSignOutDriver.mockReset();
  mockUser = null;
  mockBlockers = [];
  mockRefreshUser.mockReset();
  mockPick.mockReset();
  mockUpload.mockReset();
});

async function renderAccount(user: AuthUser | null = EMMANUEL, fresh: AuthUser | null = user) {
  mockUser = user;
  if (fresh) mockRefreshUser.mockResolvedValue({ user: fresh });
  else mockRefreshUser.mockRejectedValue(new TypeError('Network request failed'));
  const navigation = fakeNavigation();
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<AccountScreen navigation={navigation} route={{ key: 'Account', name: 'Account', params: undefined }} />);
  });
  roots.push(root);
  return { root, navigation };
}

async function openSignOutConfirmation(root: ReactTestRenderer) {
  await act(async () => {
    root.root.findByProps({ testID: 'sign-out-row' }).props.onPress();
  });
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

describe('AccountScreen -- profil du chauffeur', () => {
  it('affiche le nom, les initiales faute de photo, et le compte validé', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root } = await renderAccount();

    expect(texts(root)).toContain('Emmanuel Ebongue');
    expect(root.root.findByProps({ testID: 'account-avatar-initials' }).props.children).toBe('EE');
    expect(texts(root)).toContain('Compte chauffeur validé');
  });

  // 19 novembre : la priorité est une ligne de menu, « Priorité   112/120 », qui ouvre « Ma priorité ».
  it('« Priorité » suit « Résolution de problèmes », avec le total du serveur, et ouvre « Ma priorité »', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount({ ...EMMANUEL, driverPriority: PRIORITY });

    expect(root.root.findByProps({ testID: 'account-priority-value' }).props.children).toBe('112/120');
    const rows = root.root
      .findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('account-row-'))
      .map((node) => node.props.testID as string)
      .filter((id, index, all) => all.indexOf(id) === index);
    // 20 décembre : « Ma moto » puis « Résolution de problèmes » passent devant (PROFILE-DRIVER, MY-BIKE).
    expect(rows[0]).toBe('account-row-bike');
    expect(rows[1]).toBe('account-row-troubleshooting');
    expect(rows[2]).toBe('account-row-priority');
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-priority' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Priority');
  });

  it('sans priorité dans la session (serveur ancien), pas de ligne « Priorité »', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root } = await renderAccount();
    expect(root.root.findAllByProps({ testID: 'account-row-priority' })).toHaveLength(0);
  });

  it('« Ma caisse » est dans la liste et ouvre la recette', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'account-row-cash' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Cash');
  });

  // PROFILE-DRIVER (20 décembre) : « Résolution de problèmes » en tête, avec le nombre de blocages.
  it('« Résolution de problèmes » compte ce qui bloque le passage en ligne et ouvre la liste', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    mockBlockers = [{ code: 'SELFIE_REQUIRED' }, { code: 'LOCATION_DISABLED' }];
    const { root, navigation } = await renderAccount();
    expect(root.root.findByProps({ testID: 'account-row-troubleshooting-badge' }).findByType(Text).props.children).toBe('2');
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-troubleshooting' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('OnlineChecklist');
  });

  it('rien ne bloque : pas de pastille, « Tout est en ordre »', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    mockBlockers = [];
    const { root } = await renderAccount();
    expect(root.root.findAllByProps({ testID: 'account-row-troubleshooting-badge' })).toHaveLength(0);
    expect(texts(root)).toContain('Tout est en ordre');
  });

  it('ordre du profil : résolution, priorité, caisse, courses, documents, parrainage, paramètres, déconnexion', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    mockUser = null;
    const { root } = await renderAccount({ ...EMMANUEL, driverPriority: PRIORITY });
    const order = root.root
      .findAll((node) => typeof node.props.testID === 'string' && /^(account-row-[a-z]+|sign-out-row)$/.test(node.props.testID) && typeof node.type !== 'string')
      .map((node) => node.props.testID as string)
      .filter((id, index, all) => all.indexOf(id) === index);
    expect(order).toEqual([
      'account-row-bike',
      'account-row-troubleshooting',
      'account-row-priority',
      'account-row-cash',
      'account-row-history',
      'account-row-documents',
      'account-row-referral',
      'account-row-training',
      'account-row-help',
      'account-row-settings',
      'sign-out-row',
    ]);
  });

  // MY-BIKE (20 décembre) : la plaque de la moto affectée sur la ligne « Ma moto ».
  it('« Ma moto » porte la plaque et ouvre l’écran de la moto ; « Aucune » sans moto', async () => {
    mockRequest.mockImplementation(async (name: string) =>
      name === 'myMotorcycle' ? { motorcycle: { licensePlate: 'LT 4821 AC' }, reports: [] } : { documents: [] }
    );
    const { root, navigation } = await renderAccount();
    expect(root.root.findByProps({ testID: 'account-bike-plate' }).props.children).toBe('LT 4821 AC');
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-bike' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('MyBike');

    mockRequest.mockImplementation(async (name: string) => (name === 'myMotorcycle' ? { motorcycle: null, reports: [] } : { documents: [] }));
    const { root: none } = await renderAccount();
    expect(none.root.findByProps({ testID: 'account-bike-plate' }).props.children).toBe('Aucune');
  });

  // TRAINING (21 décembre) : le nombre de fiches à lire sur la ligne, rien quand tout est lu.
  it('« Se former » compte les fiches à lire et ouvre la formation', async () => {
    const card = (id: number, read: boolean) => ({ id, title: 'T', body: 'B', read });
    mockRequest.mockImplementation(async (name: string) =>
      name === 'training' ? { cards: [card(1, true), card(2, false), card(3, false)] } : { documents: [] }
    );
    const { root, navigation } = await renderAccount();
    expect(root.root.findByProps({ testID: 'account-training-summary' }).props.children).toBe('2 à lire');
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-training' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Training');

    mockRequest.mockImplementation(async (name: string) => (name === 'training' ? { cards: [card(1, true)] } : { documents: [] }));
    const { root: done } = await renderAccount();
    expect(done.root.findAllByProps({ testID: 'account-training-summary' })).toHaveLength(0);
  });

  it('« Aide » ouvre l’aide (HELP, 20 décembre)', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount();
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-help' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Help');
  });

  it('« Mes documents » ouvre la liste des pièces, et résume ce qui demande une action', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({ verificationStatus: 'rejected', rejectionReason: 'Photo illisible' })] });
    const { root, navigation } = await renderAccount();
    expect(root.root.findByProps({ testID: 'account-documents-summary' }).props.children).toBe('À compléter');
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-documents' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('MyDocuments');
  });

  // 20 décembre : l'apparence est passée dans les Paramètres, ouverts d'ici.
  it('« Paramètres » ouvre les Paramètres ; l’apparence n’est plus sur le profil', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount();
    expect(root.root.findAll((node) => node.props.testID === 'theme-picker')).toHaveLength(0);
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-settings' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });

  it('« Parrainer un client » ouvre le code et le QR code (parrainage, 28 novembre)', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'account-row-referral' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Referral');
  });

  it('15 novembre : approuvé avant la photo de profil, il l’ajoute ici (appareil photo avant), et la liste se relit', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({}), doc({ id: 2, documentType: 'id_card', expiresOn: null })] });
    mockPick.mockResolvedValue({ uri: 'file:///moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg', sizeBytes: 120_000 });
    mockUpload.mockResolvedValue({ id: 3, documentType: 'profile_photo', verificationStatus: 'pending' });
    const { root } = await renderAccount();

    const button = root.root.findByProps({ testID: 'account-profile-photo' });
    expect(button.findAllByType(Text).map((n) => n.props.children)).toContain('Ajouter ma photo');
    await act(async () => {
      button.props.onPress();
    });

    expect(mockPick).toHaveBeenCalledWith(expect.objectContaining({ source: 'camera', cameraFacing: 'front' }));
    expect(mockUpload).toHaveBeenCalledWith({ documentType: 'profile_photo', file: { uri: 'file:///moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg' } });
    // Les pièces sont relues après l'envoi (20 décembre : compté sur ce seul appel, le profil lit aussi la moto).
    expect(mockRequest.mock.calls.filter(([name]) => name === 'listDriverDocuments')).toHaveLength(2);
  });

  it('13 décembre : la photo du profil est celle que voient ses clients, et elle se change sous la photo', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({ documentType: 'profile_photo', expiresOn: null })] });
    const { root } = await renderAccount({ ...EMMANUEL, photoUrl: 'https://storage.test/validee.jpg' });

    const identity = root.root.findByProps({ testID: 'account-identity' });
    expect(identity.findByProps({ testID: 'account-avatar' }).props.photoUrl).toBe('https://storage.test/validee.jpg');
    const button = identity.findByProps({ testID: 'account-profile-photo' });
    expect(button.findAllByType(Text).map((n) => n.props.children)).toContain('Changer ma photo');
    // 20 décembre : les pièces sont dans « Mes documents », le bouton de la photo reste sous l'avatar.
    expect(root.root.findAllByProps({ testID: 'account-document-profile_photo' })).toHaveLength(0);
  });

  it('une nouvelle photo attend sa validation : la précédente reste, et le profil le dit', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({ documentType: 'profile_photo', verificationStatus: 'pending', expiresOn: null })] });
    const { root } = await renderAccount({ ...EMMANUEL, photoUrl: 'https://storage.test/validee.jpg' });

    expect(root.root.findByProps({ testID: 'account-avatar' }).props.photoUrl).toBe('https://storage.test/validee.jpg');
    expect(root.root.findByProps({ testID: 'account-profile-photo-pending' }).props.children).toBe(
      "Nouvelle photo envoyée : vos clients la verront quand l'agence l'aura validée."
    );
  });

  it('sa seule photo attend sa validation : le profil le dit aussi', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({ documentType: 'profile_photo', verificationStatus: 'pending', expiresOn: null })] });
    const { root } = await renderAccount();

    expect(root.root.findByProps({ testID: 'account-profile-photo-pending' }).props.children).toBe(
      "Nouvelle photo envoyée : vos clients la verront quand l'agence l'aura validée."
    );
  });

  it('un envoi de photo raté le dit, sans rien perdre de la liste', async () => {
    mockRequest.mockResolvedValue({ documents: [doc({ documentType: 'profile_photo', expiresOn: null })] });
    mockPick.mockResolvedValue({ uri: 'file:///moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg', sizeBytes: 120_000 });
    mockUpload.mockRejectedValue(new TypeError('Network request failed'));
    const { root } = await renderAccount();
    const button = root.root.findByProps({ testID: 'account-profile-photo' });
    expect(button.findAllByType(Text).map((n) => n.props.children)).toContain('Changer ma photo');
    await act(async () => {
      button.props.onPress();
    });
    expect(root.root.findByProps({ testID: 'account-profile-photo-error' }).props.children).toBe("La photo n'a pas pu être envoyée. Réessayez.");
  });

  // 20 décembre : « Se déconnecter » est la dernière ligne du profil (plus de ⋮ dans la barre).
  it('« Se déconnecter » en dernière ligne, confirmé : la déconnexion du chauffeur part', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    mockSignOutDriver.mockResolvedValue({ signedOut: true });
    const { root, navigation } = await renderAccount();
    expect(navigation.setOptions).not.toHaveBeenCalledWith(expect.objectContaining({ headerRight: expect.anything() }));

    await openSignOutConfirmation(root);
    expect(mockSignOutDriver).not.toHaveBeenCalled();
    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-confirm' }).props.onPress();
    });

    expect(mockSignOutDriver).toHaveBeenCalledTimes(1);
  });

  it('une déconnexion refusée par le serveur (course en cours) affiche son motif, la fenêtre reste ouverte', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    mockSignOutDriver.mockResolvedValue({ signedOut: false, message: 'Terminez la course en cours avant de passer hors ligne.' });
    const { root } = await renderAccount();

    await openSignOutConfirmation(root);
    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-confirm' }).props.onPress();
    });

    expect(root.root.findByProps({ testID: 'sign-out-error' }).props.children).toBe(
      'Terminez la course en cours avant de passer hors ligne.'
    );
  });

  describe('sa note (2 novembre)', () => {
    it('affiche la moyenne reçue et le nombre d’avis', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
      const { root } = await renderAccount({ ...EMMANUEL, rating: { average: 4.7, count: 12 } });
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,7 · 12 avis');
    });

    it('sous le seuil d’avis, « Nouveau » plutôt qu’une note', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
      const { root } = await renderAccount({ ...EMMANUEL, rating: { average: null, count: 2 } });
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('Nouveau · 2 avis');
    });

    it('sans aucun avis, le dit -- jamais une note de zéro', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
      const { root } = await renderAccount();
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('Pas encore d’avis');
    });

    it('la note est relue au serveur à l’ouverture : celle de la session date du démarrage', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
      const { root } = await renderAccount(EMMANUEL, { ...EMMANUEL, rating: { average: 4.5, count: 3 } });
      expect(mockRefreshUser).toHaveBeenCalled();
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,5 · 3 avis');
    });

    it('hors connexion, garde la note de la session', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
      const { root } = await renderAccount({ ...EMMANUEL, rating: { average: 4.2, count: 5 } }, null);
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,2 · 5 avis');
    });
  });

  it('« Mes courses » ouvre l’historique du chauffeur, où il corrige ses notes', async () => {
    mockRequest.mockResolvedValue({ documents: [] });
    const { root, navigation } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'account-row-history' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('RideHistory');
  });
});
