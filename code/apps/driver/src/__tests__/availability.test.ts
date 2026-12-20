// « Je ne peux plus rouler » (Ma moto, 20 décembre) : hors ligne par le même chemin que la bascule.
const mockRequest = jest.fn();
jest.mock('../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));
let mockState = 'online';
const mockSetOnline = jest.fn();
jest.mock('../location', () => ({ locationTracker: { getState: () => mockState, setOnline: (v: boolean) => mockSetOnline(v) } }));
const mockSend = jest.fn();
jest.mock('../realtime', () => ({ realtimeClient: { send: (...args: unknown[]) => mockSend(...args) } }));
jest.mock('../floatingBubble', () => ({ askOverlayPermissionOnce: jest.fn() }));

import { ApiError } from '@babana/api-client';
import { goOffline } from '../availability';

beforeEach(() => {
  mockRequest.mockReset();
  mockSetOnline.mockReset();
  mockSend.mockReset();
  mockState = 'online';
});

test('en ligne : Odoo autorise, puis le temps réel et la capture GPS suivent', async () => {
  mockRequest.mockResolvedValue({ online: false });
  expect(await goOffline()).toBeNull();
  expect(mockRequest).toHaveBeenCalledWith('setAvailability', { body: { online: false } });
  expect(mockSend).toHaveBeenCalledWith('availability.set', { online: false });
  expect(mockSetOnline).toHaveBeenCalledWith(false);
});

test('déjà hors ligne : rien ne part', async () => {
  mockState = 'offline';
  expect(await goOffline()).toBeNull();
  expect(mockRequest).not.toHaveBeenCalled();
});

test('refus du serveur (course en cours) : son motif, rien ne change sur le téléphone', async () => {
  mockRequest.mockRejectedValue(new ApiError('DRIVER_HAS_ACTIVE_RIDE', 'course', 409));
  expect(await goOffline()).toContain('course');
  expect(mockSetOnline).not.toHaveBeenCalled();
});
