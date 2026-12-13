import { launchCamera, launchImageLibrary, type CameraOptions } from 'react-native-image-picker';
import type { PhotoPicker } from './photoPicker.types';

export type { PhotoPicker, PhotoSource, PickedPhoto } from './photoPicker.types';

/**
 * Sélecteur natif de la photo de profil (13 décembre) : `react-native-image-picker`, le même que
 * l'app Chauffeur. Appareil photo par intention Android (aucune permission CAMERA à demander), ou
 * galerie. La photo est réduite à la prise : un portrait de 1024 px suffit à un avatar, et reste
 * léger sur un forfait compté.
 */
const PORTRAIT: CameraOptions = {
  mediaType: 'photo',
  maxWidth: 1024,
  maxHeight: 1024,
  quality: 0.7,
  cameraType: 'front',
  saveToPhotos: false,
  includeBase64: false,
};

export function createNativePhotoPicker(
  picker: { launchCamera: typeof launchCamera; launchImageLibrary: typeof launchImageLibrary } = { launchCamera, launchImageLibrary }
): PhotoPicker {
  return {
    sources: ['camera', 'gallery'],
    async pick({ source }) {
      const response = source === 'camera' ? await picker.launchCamera(PORTRAIT) : await picker.launchImageLibrary(PORTRAIT);
      if (response.didCancel) return null;
      if (response.errorCode) throw new Error(response.errorMessage ?? response.errorCode);
      const asset = response.assets?.[0];
      if (!asset?.uri) throw new Error('Aucune photo reçue.');
      return {
        uri: asset.uri,
        name: asset.fileName ?? 'photo.jpg',
        mimeType: asset.type ?? 'image/jpeg',
        sizeBytes: asset.fileSize ?? 0,
      };
    },
  };
}

export const photoPicker: PhotoPicker = createNativePhotoPicker();
