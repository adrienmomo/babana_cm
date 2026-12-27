import { SHEET_DRAG_DISTANCE, SHEET_FLICK_VELOCITY, sheetDragIntent } from '../sheetDrag';

describe('sheetDragIntent (THIRD-PARTY, 27 décembre)', () => {
  it('un doigt qui ne bouge pas est un appui', () => {
    expect(sheetDragIntent(2, -3, 0)).toBe('tap');
  });

  it('un glissement lent assez long décide de son sens', () => {
    expect(sheetDragIntent(0, -SHEET_DRAG_DISTANCE, -0.1)).toBe('up');
    expect(sheetDragIntent(0, SHEET_DRAG_DISTANCE, 0.1)).toBe('down');
  });

  it('un glissement lent trop court ne décide rien : le panneau revient', () => {
    expect(sheetDragIntent(0, -(SHEET_DRAG_DISTANCE - 1), -0.1)).toBeNull();
    expect(sheetDragIntent(0, SHEET_DRAG_DISTANCE - 1, 0.1)).toBeNull();
  });

  it('un coup de doigt court décide par sa vitesse', () => {
    expect(sheetDragIntent(0, -20, -SHEET_FLICK_VELOCITY)).toBe('up');
    expect(sheetDragIntent(0, 20, SHEET_FLICK_VELOCITY)).toBe('down');
  });

  it('le dernier mouvement prime : monté loin puis redescendu d’un coup, c’est vers le bas', () => {
    expect(sheetDragIntent(0, -80, SHEET_FLICK_VELOCITY + 0.2)).toBe('down');
  });
});
