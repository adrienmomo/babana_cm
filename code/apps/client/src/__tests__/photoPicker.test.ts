import { createNativePhotoPicker } from '../photoPicker';

// 13 décembre : la photo de profil du client -- appareil photo ou galerie, réduite à la prise.

const MAX = 500_000;

function picker(response: unknown) {
  return { launchCamera: jest.fn().mockResolvedValue(response), launchImageLibrary: jest.fn().mockResolvedValue(response) };
}

const asset = (fileSize: number) => ({ assets: [{ uri: 'file:///moi.jpg', fileName: 'moi.jpg', type: 'image/jpeg', fileSize }] });

test('sur le téléphone : appareil photo et galerie', () => {
  expect(createNativePhotoPicker(picker(asset(1))).sources).toEqual(['camera', 'gallery']);
});

test('appareil photo : avant, une photo réduite à la prise', async () => {
  const p = picker(asset(200_000));

  const picked = await createNativePhotoPicker(p).pick({ source: 'camera', maxBytes: MAX });

  expect(picked).toEqual({ uri: 'file:///moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg', sizeBytes: 200_000 });
  expect(p.launchCamera).toHaveBeenCalledWith(
    expect.objectContaining({ mediaType: 'photo', cameraType: 'front', maxWidth: 1024, maxHeight: 1024, quality: 0.7, saveToPhotos: false })
  );
});

test('galerie : la même réduction', async () => {
  const p = picker(asset(200_000));

  await createNativePhotoPicker(p).pick({ source: 'gallery', maxBytes: MAX });

  expect(p.launchImageLibrary).toHaveBeenCalledWith(expect.objectContaining({ maxWidth: 1024, quality: 0.7 }));
  expect(p.launchCamera).not.toHaveBeenCalled();
});

test('annulé : rien, sans erreur', async () => {
  await expect(createNativePhotoPicker(picker({ didCancel: true })).pick({ source: 'gallery', maxBytes: MAX })).resolves.toBeNull();
});

test('une erreur du sélecteur remonte', async () => {
  const p = picker({ errorCode: 'camera_unavailable', errorMessage: 'pas de caméra' });
  await expect(createNativePhotoPicker(p).pick({ source: 'camera', maxBytes: MAX })).rejects.toThrow('pas de caméra');
});
