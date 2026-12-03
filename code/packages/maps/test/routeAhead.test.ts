import { routeAhead, routeForDisplay } from '../src/routeAhead';

// 3 décembre : le tracé ne montre que ce qui reste à parcourir -- jamais la portion que la moto a
// déjà dépassée (demande du maître d'ouvrage, en regardant une course simulée).
const A = { latitude: 4.05, longitude: 9.70 };
const B = { latitude: 4.05, longitude: 9.71 };
const C = { latitude: 4.06, longitude: 9.71 };
const ROUTE = [A, B, C];

describe('routeAhead', () => {
  test('coupe le tracé à la projection de la moto sur le segment en cours', () => {
    const ahead = routeAhead(ROUTE, { latitude: 4.0501, longitude: 9.705 });
    expect(ahead[0]?.latitude).toBeCloseTo(4.05, 6);
    expect(ahead[0]?.longitude).toBeCloseTo(9.705, 6);
    expect(ahead.slice(1)).toEqual([B, C]);
  });

  test('sur le deuxième segment, le premier est entièrement retiré', () => {
    const ahead = routeAhead(ROUTE, { latitude: 4.055, longitude: 9.7101 });
    expect(ahead[0]?.latitude).toBeCloseTo(4.055, 6);
    expect(ahead[0]?.longitude).toBeCloseTo(9.71, 6);
    expect(ahead.slice(1)).toEqual([C]);
  });

  test('avant le départ du tracé, il reste entier', () => {
    expect(routeAhead(ROUTE, { latitude: 4.05, longitude: 9.69 })).toEqual(ROUTE);
  });

  test("au bout du tracé, il ne reste que l'arrivée", () => {
    expect(routeAhead(ROUTE, { latitude: 4.07, longitude: 9.71 })).toEqual([C]);
  });

  test('un tracé de moins de deux points est rendu tel quel', () => {
    expect(routeAhead([A], B)).toEqual([A]);
  });
});

describe('routeForDisplay', () => {
  const driver = { id: 'me', kind: 'driver' as const, position: { latitude: 4.0501, longitude: 9.705 } };

  test('avec une seule moto, le tracé part de la moto, et garde la clé du tracé entier', () => {
    const shown = routeForDisplay({ points: ROUTE }, [driver]);
    expect(shown?.points).toHaveLength(3);
    expect(shown?.points[0]?.longitude).toBeCloseTo(9.705, 6);
    // La clé ne change pas quand la moto avance : la carte ne recadre pas le tracé à chaque relevé.
    const later = routeForDisplay({ points: ROUTE }, [{ ...driver, position: { latitude: 4.055, longitude: 9.7101 } }]);
    expect(later?.key).toBe(shown?.key);
  });

  test('sans moto, ou avec plusieurs, le tracé est entier', () => {
    expect(routeForDisplay({ points: ROUTE }, [])?.points).toEqual(ROUTE);
    expect(routeForDisplay({ points: ROUTE }, [driver, { ...driver, id: 'other' }])?.points).toEqual(ROUTE);
  });

  test('sans tracé, rien', () => {
    expect(routeForDisplay(undefined, [driver])).toBeUndefined();
  });
});
