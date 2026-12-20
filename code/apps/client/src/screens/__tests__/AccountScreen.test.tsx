import React from 'react';
import { Image, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '@babana/api-client';

let mockUser: AuthUser | null = null;
// Le profil relit `GET /me` à l'ouverture (la note bouge après chaque course) ; par défaut, le
// serveur renvoie le même profil que la session.
const mockRefreshUser = jest.fn();
const mockSignOut = jest.fn();
jest.mock('../../auth', () => ({
  authClient: { getUser: () => mockUser, refreshUser: (...args: unknown[]) => mockRefreshUser(...args) },
  apiClient: {},
  signOut: () => mockSignOut(),
}));

// 13 décembre : la photo de profil -- le sélecteur et l'envoi, remplacés ici.
const mockUploadPhoto = jest.fn();
jest.mock('../../profilePhoto', () => ({
  profilePhotoUploader: { upload: (...args: unknown[]) => mockUploadPhoto(...args) },
}));
const mockPick = jest.fn();
let mockSources: string[] = ['camera', 'gallery'];
jest.mock('../../photoPicker', () => ({
  photoPicker: {
    get sources() {
      return mockSources;
    },
    pick: (...args: unknown[]) => mockPick(...args),
  },
}));

import { AccountScreen } from '../AccountScreen';

const AMINA: AuthUser = {
  id: 'u1',
  role: 'client',
  displayName: 'Amina Ngo',
  photoUrl: null,
  phoneVerified: true,
  rating: { average: null, count: 0 },
};

type Options = { headerRight?: () => React.ReactElement };

function fakeNavigation() {
  const options: Options = {};
  return {
    navigate: jest.fn(),
    setOptions: jest.fn((next: Options) => Object.assign(options, next)),
    options,
  };
}

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockSignOut.mockReset();
  mockUser = null;
  mockRefreshUser.mockReset();
  mockUploadPhoto.mockReset();
  mockPick.mockReset();
  mockSources = ['camera', 'gallery'];
});

async function renderAccount(user: AuthUser | null = AMINA, fresh: AuthUser | null = user) {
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

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

describe('AccountScreen -- profil du client', () => {
  it('affiche le nom, les initiales faute de photo, et le numéro vérifié', async () => {
    const { root } = await renderAccount();

    expect(texts(root)).toContain('Amina Ngo');
    expect(root.root.findByProps({ testID: 'account-avatar-initials' }).props.children).toBe('AN');
    expect(texts(root)).toContain('Numéro de téléphone vérifié');
  });

  it('montre la photo quand il y en a une, et revient aux initiales si elle ne charge pas', async () => {
    const { root } = await renderAccount({ ...AMINA, photoUrl: 'https://example.test/amina.jpg' });

    const image = root.root.findByType(Image);
    expect(image.props.source).toEqual({ uri: 'https://example.test/amina.jpg' });
    expect(root.root.findAllByProps({ testID: 'account-avatar-initials' })).toHaveLength(0);

    await act(async () => {
      image.props.onError();
    });

    expect(root.root.findAllByType(Image)).toHaveLength(0);
    expect(root.root.findByProps({ testID: 'account-avatar-initials' }).props.children).toBe('AN');
  });

  it('ne prétend pas que le numéro est vérifié quand il ne l’est pas', async () => {
    const { root } = await renderAccount({ ...AMINA, phoneVerified: false });
    expect(texts(root)).not.toContain('Numéro de téléphone vérifié');
  });

  it('« Mes courses » ouvre l’historique', async () => {
    const { root, navigation } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'account-row-history' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('History');
    expect(texts(root)).toContain('Mes courses');
  });

  it('« Code de parrainage » ouvre la saisie du code (parrainage, 28 novembre)', async () => {
    const { root, navigation } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'account-row-referral' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Referral');
    expect(texts(root)).toContain('Code de parrainage');
  });

  it('« Mes adresses » ouvre les adresses enregistrées (FAVORITE-PLACES, 20 décembre)', async () => {
    const { root, navigation } = await renderAccount();
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-places' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Places');
  });

  it('« Contacts de confiance » ouvre leur écran (TRUSTED-CONTACTS, 20 décembre)', async () => {
    const { root, navigation } = await renderAccount();
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-trusted' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('TrustedContacts');
  });

  it('« Aide » ouvre l’aide (HELP, 20 décembre)', async () => {
    const { root, navigation } = await renderAccount();
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-help' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Help');
  });

  // 20 décembre : l'apparence est passée dans les Paramètres, ouverts d'ici.
  it('« Paramètres » ouvre les Paramètres ; l’apparence n’est plus sur le profil', async () => {
    const { root, navigation } = await renderAccount();
    expect(root.root.findAll((node) => node.props.testID === 'theme-picker')).toHaveLength(0);
    await act(async () => {
      root.root.findByProps({ testID: 'account-row-settings' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });

  it('le moyen de paiement est dit : espèces au chauffeur', async () => {
    const { root } = await renderAccount();
    expect(texts(root)).toContain('Paiement');
    expect(texts(root)).toContain('Espèces');
  });

  // 20 décembre : « Se déconnecter » est la dernière ligne du profil (plus de ⋮ dans la barre).
  it('« Se déconnecter » en dernière ligne demande confirmation avant de déconnecter', async () => {
    const { root, navigation } = await renderAccount();
    expect(navigation.options.headerRight).toBeUndefined();

    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-row' }).props.onPress();
    });
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(texts(root)).toContain('Se déconnecter de Babana ?');

    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-confirm' }).props.onPress();
    });
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('« Annuler » referme la confirmation sans déconnecter', async () => {
    const { root } = await renderAccount();

    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-row' }).props.onPress();
    });
    await act(async () => {
      root.root.findByProps({ testID: 'sign-out-cancel' }).props.onPress();
    });

    expect(mockSignOut).not.toHaveBeenCalled();
    expect(root.root.findAllByProps({ testID: 'sign-out-confirm' })).toHaveLength(0);
  });

  describe('sa note (2 novembre)', () => {
    it('affiche la moyenne reçue et le nombre d’avis', async () => {
      const { root } = await renderAccount({ ...AMINA, rating: { average: 4.7, count: 12 } });
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,7 · 12 avis');
    });

    it('sous le seuil d’avis, « Nouveau » plutôt qu’une note', async () => {
      const { root } = await renderAccount({ ...AMINA, rating: { average: null, count: 2 } });
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('Nouveau · 2 avis');
    });

    it('sans aucun avis, le dit -- jamais une note de zéro', async () => {
      const { root } = await renderAccount();
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('Pas encore d’avis');
    });

    it('la note est relue au serveur à l’ouverture : celle de la session date du démarrage', async () => {
      const { root } = await renderAccount(AMINA, { ...AMINA, rating: { average: 4.5, count: 3 } });
      expect(mockRefreshUser).toHaveBeenCalled();
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,5 · 3 avis');
    });

    it('hors connexion, garde la note de la session', async () => {
      const { root } = await renderAccount({ ...AMINA, rating: { average: 4.2, count: 5 } }, null);
      expect(root.root.findByProps({ testID: 'account-rating' }).props.children).toBe('★ 4,2 · 5 avis');
    });
  });
});

// 13 décembre (maître d'ouvrage) : « Drivers and client should be able to edit their profile
// photo ». La photo du client vaut tout de suite ; seuls lui et le chauffeur de sa course la voient.
describe('AccountScreen -- la photo de profil du client', () => {
  const PICKED = { uri: 'file:///moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg', sizeBytes: 150_000 };
  const WITH_PHOTO = { ...AMINA, photoUrl: 'https://storage.test/clients/1/profile_photo/moi.jpg' };
  const press = (root: ReactTestRenderer, testID: string) =>
    act(async () => {
      root.root.findByProps({ testID }).props.onPress();
    });
  const avatarUrl = (root: ReactTestRenderer) => root.root.findByProps({ testID: 'account-avatar' }).props.photoUrl;

  it("appareil photo ou galerie, puis la photo est la sienne tout de suite", async () => {
    mockPick.mockResolvedValue(PICKED);
    mockUploadPhoto.mockResolvedValue(WITH_PHOTO);
    const { root } = await renderAccount();
    expect(root.root.findByProps({ testID: 'account-photo' }).findAllByType(Text).map((n) => n.props.children)).toContain('Ajouter une photo');

    await press(root, 'account-photo');
    expect(root.root.findAllByProps({ testID: 'account-photo-camera' }).length).toBeGreaterThan(0);
    mockRefreshUser.mockResolvedValue({ user: WITH_PHOTO });
    await press(root, 'account-photo-gallery');

    expect(mockPick).toHaveBeenCalledWith({ source: 'gallery', maxBytes: expect.any(Number) });
    expect(mockUploadPhoto).toHaveBeenCalledWith(PICKED);
    expect(avatarUrl(root)).toBe(WITH_PHOTO.photoUrl);
    // La session aussi : l'avatar de l'accueil la relit.
    expect(mockRefreshUser).toHaveBeenCalledTimes(2);
    expect(root.root.findAllByProps({ testID: 'account-photo-camera' })).toHaveLength(0);
    expect(root.root.findByProps({ testID: 'account-photo' }).findAllByType(Text).map((n) => n.props.children)).toContain('Changer ma photo');
  });

  it('une seule source (navigateur) : le bouton l’ouvre directement', async () => {
    mockSources = ['gallery'];
    mockPick.mockResolvedValue(PICKED);
    mockUploadPhoto.mockResolvedValue(WITH_PHOTO);
    const { root } = await renderAccount();
    mockRefreshUser.mockResolvedValue({ user: WITH_PHOTO });

    await press(root, 'account-photo');

    expect(mockPick).toHaveBeenCalledWith({ source: 'gallery', maxBytes: expect.any(Number) });
    expect(avatarUrl(root)).toBe(WITH_PHOTO.photoUrl);
  });

  it('annulé : rien n’est envoyé, la photo reste', async () => {
    mockPick.mockResolvedValue(null);
    const { root } = await renderAccount(WITH_PHOTO);

    await press(root, 'account-photo');
    await press(root, 'account-photo-camera');

    expect(mockPick).toHaveBeenCalledWith({ source: 'camera', maxBytes: expect.any(Number) });
    expect(mockUploadPhoto).not.toHaveBeenCalled();
    expect(avatarUrl(root)).toBe(WITH_PHOTO.photoUrl);
  });

  it('un envoi raté le dit, et la photo précédente reste', async () => {
    mockPick.mockResolvedValue(PICKED);
    mockUploadPhoto.mockRejectedValue(new TypeError('Network request failed'));
    const { root } = await renderAccount(WITH_PHOTO);

    await press(root, 'account-photo');
    await press(root, 'account-photo-gallery');

    expect(root.root.findByProps({ testID: 'account-photo-error' }).props.children).toBe("La photo n'a pas pu être envoyée. Réessayez.");
    expect(avatarUrl(root)).toBe(WITH_PHOTO.photoUrl);
  });

  it('une image refusée par le serveur le dit', async () => {
    const { ApiError } = jest.requireActual('@babana/api-client');
    mockPick.mockResolvedValue(PICKED);
    mockUploadPhoto.mockRejectedValue(new ApiError('DOCUMENT_TYPE_MISMATCH', 'x', 400));
    const { root } = await renderAccount();

    await press(root, 'account-photo');
    await press(root, 'account-photo-gallery');

    expect(root.root.findByProps({ testID: 'account-photo-error' }).props.children).toBe('Cette image ne peut pas servir de photo : choisissez une photo JPEG ou PNG.');
  });

  it('trop lourde : le dit, sans rien envoyer', async () => {
    mockPick.mockResolvedValue({ ...PICKED, sizeBytes: 50 * 1024 * 1024 });
    const { root } = await renderAccount();

    await press(root, 'account-photo');
    await press(root, 'account-photo-gallery');

    expect(mockUploadPhoto).not.toHaveBeenCalled();
    expect(root.root.findByProps({ testID: 'account-photo-error' }).props.children).toBe('La photo est trop lourde. Choisissez-en une autre.');
  });
});
