import { LOCATION_CAPTURE_INTERVAL_MOVING_MS, LOCATION_CAPTURE_INTERVAL_RIDE_MS } from '../../../config';

// 3 décembre : en course, le client suit la moto avec une seconde de retard au plus. Le serveur
// relaie chaque position dès qu'il la reçoit (services/realtime, `onDriverPosition`) : c'est la
// cadence de relevé du chauffeur qui fixe ce retard. Hors course, la cadence de D85 ne change pas.
test('une position par seconde en course, par défaut', () => {
  expect(LOCATION_CAPTURE_INTERVAL_RIDE_MS).toBe(1_000);
});

test('hors course, en mouvement : 5 s, inchangé', () => {
  expect(LOCATION_CAPTURE_INTERVAL_MOVING_MS).toBe(5_000);
});
