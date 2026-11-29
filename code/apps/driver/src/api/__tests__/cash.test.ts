// L'argent du chauffeur (api/cash.ts) est mocké dans les tests d'écran -- ce fichier est la seule
// preuve que l'enveloppe appelle réellement les bons endpoints du contrat, avec les bons arguments.
// (29 novembre : fetchCashSummary et declareRemittance ont disparu avec l'encaisse à remettre.)
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

import { fetchActivity, fetchWallet, requestWalletOperation } from '../cash';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('api/cash.ts', () => {
  it('fetchWallet appelle GET driverWallet sans argument', async () => {
    const response = { balance: 4930 };
    mockRequest.mockResolvedValueOnce(response);
    await expect(fetchWallet()).resolves.toBe(response);
    expect(mockRequest).toHaveBeenCalledWith('driverWallet');
  });

  it('fetchActivity appelle GET driverActivity sans argument', async () => {
    const response = { day: [], week: [], month: [] };
    mockRequest.mockResolvedValueOnce(response);
    await expect(fetchActivity()).resolves.toBe(response);
    expect(mockRequest).toHaveBeenCalledWith('driverActivity');
  });

  it('requestWalletOperation envoie le type et le montant à createWalletRequest', async () => {
    const response = { balance: 4930, requests: [] };
    mockRequest.mockResolvedValueOnce(response);
    await expect(requestWalletOperation('withdrawal', 1500)).resolves.toBe(response);
    expect(mockRequest).toHaveBeenCalledWith('createWalletRequest', { body: { type: 'withdrawal', amount: 1500 } });
  });
});
