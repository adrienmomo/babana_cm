const mockLogout = jest.fn();
jest.mock('../../config', () => ({ API_BASE_URL: 'https://api.test' }));
jest.mock('@babana/api-client', () => ({
  createHttpClient: () => ({ request: jest.fn() }),
  secureTokenStorage: {},
  withTransparentRefresh: (client: unknown) => client,
  // I18N-EN : la phrase d'un code passe par `userMessage` (langue courante).
  userMessage: (code: string) => ({ ACCOUNT_IS_CLIENT: 'message compte client' } as Record<string, string>)[code],
  AuthClient: class {
    logout = () => mockLogout();
  },
}));

import { dismissClientAccount, onSessionLost, signOut, takeSessionLossNotice } from '../auth';

describe('signOut -- déconnexion volontaire', () => {
  it('efface la session puis prévient les abonnés (garde d’authentification, temps réel), dans cet ordre', async () => {
    const order: string[] = [];
    mockLogout.mockImplementation(async () => {
      order.push('logout');
    });
    const unsubscribe = onSessionLost(() => order.push('session-lost'));

    await signOut();

    expect(order).toEqual(['logout', 'session-lost']);
    unsubscribe();
  });
});

describe('dismissClientAccount -- compte client dans Babana Pro (18 décembre)', () => {
  it('efface la session, prévient les abonnés, puis l’écran de connexion dit pourquoi, une fois', async () => {
    const order: string[] = [];
    mockLogout.mockImplementation(async () => {
      order.push('logout');
    });
    const unsubscribe = onSessionLost(() => order.push('session-lost'));

    await dismissClientAccount();

    expect(order).toEqual(['logout', 'session-lost']);
    expect(takeSessionLossNotice()).toBe('message compte client');
    expect(takeSessionLossNotice()).toBeNull();
    unsubscribe();
  });
});
