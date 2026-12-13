import { createWebPhotoPicker, type BrowserFile, type FileInputLike } from '../photoPicker.web';

/**
 * Export web (D22) : la photo se choisit avec le sélecteur de fichiers du navigateur, envoyée telle
 * quelle (le fichier lui-même, `blob`) -- pas d'appareil photo proposé.
 */
type FakeInput = FileInputLike & { files: BrowserFile[] | null; click: jest.Mock };

function fakeInput(): FakeInput {
  return { type: '', accept: '', files: null, onchange: null, oncancel: null, click: jest.fn() };
}

test('dans un navigateur : la galerie seulement', () => {
  expect(createWebPhotoPicker(() => fakeInput(), () => 'blob:x').sources).toEqual(['gallery']);
});

test('le fichier choisi est rendu avec son type, sa taille, et lui-même', async () => {
  const input = fakeInput();
  const file = { name: 'moi.png', size: 3, type: 'image/png' } as BrowserFile;
  const picker = createWebPhotoPicker(() => input, () => 'blob:moi');

  const pending = picker.pick({ source: 'gallery', maxBytes: 1000 });
  expect(input.type).toBe('file');
  expect(input.accept).toBe('image/jpeg,image/png');
  expect(input.click).toHaveBeenCalled();
  input.files = [file];
  input.onchange?.();

  await expect(pending).resolves.toEqual({ uri: 'blob:moi', name: 'moi.png', mimeType: 'image/png', sizeBytes: 3, blob: file });
});

test('fermé sans choisir : rien', async () => {
  const input = fakeInput();
  const pending = createWebPhotoPicker(() => input, () => 'blob:x').pick({ source: 'gallery', maxBytes: 1000 });

  input.oncancel?.();

  await expect(pending).resolves.toBeNull();
});
