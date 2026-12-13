import { blockerLine } from '../onlineBlockerActions';

describe('« Pour passer en ligne » : une action par motif du serveur', () => {
  test('13 décembre : sans photo de profil, la ligne mène au profil, où la photo se prend', () => {
    const line = blockerLine({
      source: 'server',
      code: 'PROFILE_PHOTO_REQUIRED',
      message: 'Ajoutez votre photo de profil : le client la voit pendant la course.',
    });

    // Un titre qui convient aux deux messages du serveur : photo à ajouter, ou en attente.
    expect(line.title).toBe('Ma photo de profil');
    expect(line.detail).toBe('Ajoutez votre photo de profil : le client la voit pendant la course.');
    expect(line.action).toEqual({ kind: 'navigate', route: 'Account' });
    expect(line.glyph).not.toBe('!');
  });

  test('le texte du motif reste celui du serveur (photo en attente de validation)', () => {
    const line = blockerLine({ source: 'server', code: 'PROFILE_PHOTO_REQUIRED', message: "Votre photo de profil attend sa validation par l'agence." });

    expect(line.detail).toBe("Votre photo de profil attend sa validation par l'agence.");
  });
});
