import { normalizePassenger, saveRelative } from '../passengers';

const awa = { name: 'Awa', phone: '+237690000001' };

test.each(['690000001', '690 00 00 01', '+237 (690) 00-00-01', '00237690000001', '237690000001'])('normalise %s', (raw) => {
  expect(normalizePassenger(' Awa ', raw)).toEqual(awa);
});

test.each(['', '++237690000001', '+33600000000', '69000', '6900000012', '000000000'])('refuse %s', (raw) => {
  expect(normalizePassenger('Awa', raw)).toBeNull();
});

test('nom obligatoire, modification et unicité par téléphone', () => {
  expect(normalizePassenger('  ', awa.phone)).toBeNull();
  expect(saveRelative([awa], awa)).toBeNull();
  const next = { ...awa, name: 'Nana' };
  expect(saveRelative([awa], next, awa.phone)).toEqual([next]);
});
