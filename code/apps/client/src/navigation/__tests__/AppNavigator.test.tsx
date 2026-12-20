import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { getLocale, setLocale } from '@babana/i18n';

jest.mock('../../bootstrap', () => ({ bootstrap: jest.fn() }));

let sessionLostListener: (() => void) | null = null;
jest.mock('../../auth', () => ({
  authClient: { restore: jest.fn(), refreshUser: jest.fn(), getUser: jest.fn(() => null) },
  // `request` : l'écran « Votre nom » (11 décembre) ; le reste du temps, l'objet n'a besoin que
  // d'exister pour l'argument que `useSession` (index.tsx) passe à refreshUser (D35).
  apiClient: { request: jest.fn() },
  onSessionLost: (listener: () => void) => {
    sessionLostListener = listener;
    return () => {
      sessionLostListener = null;
    };
  },
}));

// HomeScreen (L6-06) a ses propres tests (HomeScreen.test.tsx) -- ici, seul l'aiguillage de
// navigation compte, même raison que le mock de SignInScreen ci-dessous : un écran métier réel
// ouvrirait une connexion temps réel et demanderait la position GPS, hors du périmètre de ce
// fichier.
jest.mock('../../screens/HomeScreen', () => {
  const { Text: RNText } = jest.requireActual('react-native');
  return { HomeScreen: () => <RNText>Accueil</RNText> };
});

// 11 décembre : « nom à donner » gardé sur le téléphone, en mémoire ici.
let mockNamePending = false;
jest.mock('../../namePending', () => ({
  loadNamePending: async () => mockNamePending,
  rememberNamePending: (pending: boolean) => {
    mockNamePending = pending;
  },
}));

jest.mock('../../screens/SignInScreen', () => {
  const { Text: RNText, Pressable, View } = jest.requireActual('react-native');
  const session = (user: Record<string, unknown>) => ({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, user });
  return {
    SignInScreen: ({ onSignedIn }: { onSignedIn: (session: unknown) => void }) => (
      <View>
        <Pressable
          accessibilityRole="button"
          testID="fake-sign-in"
          onPress={() =>
            onSignedIn(session({ id: 'u1', role: 'client', displayName: 'Amina', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 } }))
          }
        >
          <RNText>sign-in-screen</RNText>
        </Pressable>
        {/* Un compte tout juste créé par téléphone (11 décembre) : son nom est son numéro. */}
        <Pressable
          accessibilityRole="button"
          testID="fake-new-account-sign-in"
          onPress={() =>
            onSignedIn(
              session({ id: 'u2', role: 'client', displayName: '+237690000001', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 }, nameRequired: true })
            )
          }
        />
      </View>
    ),
  };
});

import { authClient } from '../../auth';
import { AppNavigator, navigationRef } from '../index';

const mockRestore = authClient.restore as jest.Mock;
const mockRefreshUser = authClient.refreshUser as jest.Mock;

async function renderApp(): Promise<ReactTestRenderer> {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<AppNavigator />);
  });
  return root;
}

describe('AppNavigator Client (L6-00)', () => {
  afterEach(() => {
    jest.clearAllMocks();
    sessionLostListener = null;
  });

  it("sans session, seul l'écran de connexion est monté -- aucun écran métier n'existe dans l'arbre (critère 3)", async () => {
    mockRestore.mockResolvedValue(null);
    const root = await renderApp();

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).toContain('sign-in-screen');
    expect(texts.join(' ')).not.toContain('Accueil');
  });

  it("sans session, naviguer directement vers un écran métier ne l'affiche pas (critère 3)", async () => {
    mockRestore.mockResolvedValue(null);
    const root = await renderApp();

    // Le navigateur monté est AuthStack (seule route : "SignIn") -- "Home" n'y existe pas.
    // React Navigation journalise un avertissement et ne fait rien, plutôt que de planter.
    await act(async () => {
      navigationRef.navigate('Home' as never);
    });

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).toContain('sign-in-screen');
    expect(texts.join(' ')).not.toContain('Accueil');
  });

  it('une session déjà valide au démarrage monte directement les écrans métier', async () => {
    mockRestore.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    mockRefreshUser.mockResolvedValue({
      user: { id: 'u1', role: 'client', displayName: 'Amina', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 } },
    });
    const root = await renderApp();

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).toContain('Accueil');
  });

  it('I18N-EN : la langue du profil reçu au démarrage devient celle des écrans', async () => {
    mockRestore.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    mockRefreshUser.mockResolvedValue({
      user: { id: 'u1', role: 'client', displayName: 'Amina', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 }, language: 'en' },
    });
    try {
      await renderApp();
      expect(getLocale()).toBe('en');
    } finally {
      setLocale('fr');
    }
  });

  it('la connexion fait apparaître les écrans métier', async () => {
    mockRestore.mockResolvedValue(null);
    const root = await renderApp();

    await act(async () => {
      root.root.findByProps({ testID: 'fake-sign-in' }).props.onPress();
    });

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).toContain('Accueil');
  });

  it("la perte de session en cours d'usage ramène à la connexion, depuis n'importe quel écran (critère 4)", async () => {
    mockRestore.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    mockRefreshUser.mockResolvedValue({
      user: { id: 'u1', role: 'client', displayName: 'Amina', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 } },
    });
    const root = await renderApp();
    expect(root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ')).toContain('Accueil');

    await act(async () => {
      sessionLostListener?.();
    });

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).toContain('sign-in-screen');
    expect(texts.join(' ')).not.toContain('Accueil');
  });

  it("l'accueil porte l'avatar du profil à droite de sa barre, plus le lien « Mes courses » (2 novembre)", async () => {
    mockRestore.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    mockRefreshUser.mockResolvedValue({
      user: { id: 'u1', role: 'client', displayName: 'Amina', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 } },
    });
    (authClient.getUser as jest.Mock).mockReturnValue({
      id: 'u1',
      role: 'client',
      displayName: 'Amina Ngo',
      photoUrl: null,
      phoneVerified: true,
      rating: { average: null, count: 0 },
    });
    const root = await renderApp();

    const texts = root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children));
    expect(texts.join(' ')).not.toContain('Mes courses');
    const button = root.root.findByProps({ testID: 'open-profile' });
    expect(button.props.accessibilityLabel).toBe('Mon profil');

    await act(async () => {
      button.props.onPress();
    });
    expect(navigationRef.getCurrentRoute()?.name).toBe('Account');
  });

  it('13 décembre : une photo changée sur le profil est celle de l’avatar au retour sur l’accueil', async () => {
    const AMINA = { id: 'u1', role: 'client', displayName: 'Amina Ngo', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 } };
    const PHOTO = 'https://storage.test/clients/1/profile_photo/moi.jpg';
    mockRestore.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
    mockRefreshUser.mockResolvedValue({ user: AMINA });
    (authClient.getUser as jest.Mock).mockReturnValue(AMINA);
    const root = await renderApp();
    const avatarUrl = () => root.root.findByProps({ testID: 'open-profile-avatar' }).props.photoUrl;
    expect(avatarUrl()).toBeNull();

    await act(async () => {
      root.root.findByProps({ testID: 'open-profile' }).props.onPress();
    });
    // Ce que l'écran du profil a fait de la session : la nouvelle photo.
    (authClient.getUser as jest.Mock).mockReturnValue({ ...AMINA, photoUrl: PHOTO });
    await act(async () => {
      navigationRef.goBack();
    });

    expect(navigationRef.getCurrentRoute()?.name).toBe('Home');
    expect(avatarUrl()).toBe(PHOTO);
  });
});

// 11 décembre (maître d'ouvrage) : un nouveau compte donne son nom après le code ; l'app reste
// sur cet écran, et y rouvre, tant que le nom n'est pas donné.
describe('AppNavigator Client -- le nom d’un nouveau compte', () => {
  const NAMELESS = { id: 'u2', role: 'client', displayName: '+237690000001', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 }, nameRequired: true };
  const NAMED = { ...NAMELESS, displayName: 'Amina Ndjock', nameRequired: false };
  const RESTORED = { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 };
  const allTexts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');
  const mockApiRequest = (jest.requireMock('../../auth') as { apiClient: { request: jest.Mock } }).apiClient.request;

  afterEach(() => {
    jest.clearAllMocks();
    mockNamePending = false;
  });

  it('après le code, un nouveau compte ne voit que « Votre nom » -- aucun écran métier', async () => {
    mockRestore.mockResolvedValue(null);
    const root = await renderApp();
    await act(async () => {
      root.root.findByProps({ testID: 'fake-new-account-sign-in' }).props.onPress();
    });

    expect(allTexts(root)).toContain('Comment vous appelez-vous ?');
    expect(allTexts(root)).not.toContain('Accueil');
    expect(mockNamePending).toBe(true);
  });

  it('rouvert sans nom donné : de nouveau « Votre nom »', async () => {
    mockRestore.mockResolvedValue(RESTORED);
    mockRefreshUser.mockResolvedValue({ user: NAMELESS });
    const root = await renderApp();

    expect(allTexts(root)).toContain('Comment vous appelez-vous ?');
    expect(allTexts(root)).not.toContain('Accueil');
  });

  it('rouvert hors connexion, nom encore à donner (gardé sur le téléphone) : « Votre nom »', async () => {
    mockNamePending = true;
    mockRestore.mockResolvedValue({ ...RESTORED, user: { ...NAMED, displayName: '', nameRequired: undefined } });
    mockRefreshUser.mockRejectedValue(new TypeError('Network request failed'));
    const root = await renderApp();

    expect(allTexts(root)).toContain('Comment vous appelez-vous ?');
  });

  it('le nom donné ouvre l’accueil, et n’est plus demandé', async () => {
    mockRestore.mockResolvedValue(RESTORED);
    mockRefreshUser.mockResolvedValueOnce({ user: NAMELESS }).mockResolvedValue({ user: NAMED });
    mockApiRequest.mockResolvedValue(NAMED);
    const root = await renderApp();

    await act(async () => {
      root.root.find((node) => node.props.testID === 'name-input' && typeof node.type !== 'string').props.onChangeText('Amina Ndjock');
    });
    await act(async () => {
      root.root.find((node) => node.props.testID === 'name-submit' && typeof node.type !== 'string').props.onPress();
    });

    expect(allTexts(root)).toContain('Accueil');
    expect(mockNamePending).toBe(false);
  });
});
