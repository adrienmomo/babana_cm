/**
 * Lien du QR code, export web (parrainage, 28 novembre) : `https://<domaine>/r/<CODE>` ouvre le
 * bundle ; le code est retenu jusqu'à sa validation, l'adresse revient à `/`.
 */
type FakeWindow = {
  location: { pathname: string };
  history: { replaceState: jest.Mock };
  sessionStorage: { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
};

function fakeWindow(pathname: string, stored: Record<string, string> = {}): FakeWindow {
  return {
    location: { pathname },
    history: { replaceState: jest.fn() },
    sessionStorage: {
      getItem: jest.fn((key: string) => stored[key] ?? null),
      setItem: jest.fn((key: string, value: string) => {
        stored[key] = value;
      }),
      removeItem: jest.fn((key: string) => {
        delete stored[key];
      }),
    },
  };
}

function load(win: FakeWindow | undefined): typeof import('../referralLink.web') {
  (globalThis as { window?: FakeWindow }).window = win;
  let mod!: typeof import('../referralLink.web');
  jest.isolateModules(() => {
    mod = require('../referralLink.web');
  });
  return mod;
}

afterEach(() => {
  delete (globalThis as { window?: FakeWindow }).window;
});

describe('referralLink (web)', () => {
  it('reads the code of the link, uppercased, and puts the address back to /', () => {
    const win = fakeWindow('/r/k7m2qx');
    const link = load(win);
    expect(link.pendingReferralCode()).toBe('K7M2QX');
    expect(win.history.replaceState).toHaveBeenCalledWith(null, '', '/');
  });

  it('keeps the code across a reload of the tab until it is validated', () => {
    const stored: Record<string, string> = {};
    load(fakeWindow('/r/K7M2QX', stored));
    const reloaded = load(fakeWindow('/', stored));
    expect(reloaded.pendingReferralCode()).toBe('K7M2QX');
    reloaded.clearPendingReferralCode();
    expect(reloaded.pendingReferralCode()).toBeNull();
    expect(load(fakeWindow('/', stored)).pendingReferralCode()).toBeNull();
  });

  it('ignores any other address', () => {
    const win = fakeWindow('/s/abcdef');
    expect(load(win).pendingReferralCode()).toBeNull();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  it('works without storage (private browsing) and without a browser at all', () => {
    const win = fakeWindow('/r/K7M2QX');
    win.sessionStorage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(load(win).pendingReferralCode()).toBe('K7M2QX');
    expect(load(undefined).pendingReferralCode()).toBeNull();
  });
});
