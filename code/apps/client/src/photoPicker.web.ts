import type { PhotoPicker } from './photoPicker.types';

export type { PhotoPicker, PhotoSource, PickedPhoto } from './photoPicker.types';

/**
 * Export web (D22) : la photo de profil se choisit avec le sélecteur de fichiers du navigateur, et
 * part telle quelle (`blob`) -- pas de réduction ici ; l'écran refuse un fichier au-dessus du
 * plafond configuré. Webpack résout ce fichier avant `photoPicker.ts` (même règle que
 * `location.web.ts`).
 */
// Surface minimale du navigateur : le tsconfig de l'app (React Native) n'inclut pas `lib.dom`
// (même règle que `referralLink.web.ts`).
export interface BrowserFile extends Blob {
  readonly name: string;
}
export interface FileInputLike {
  type: string;
  accept: string;
  readonly files: ArrayLike<BrowserFile> | null;
  onchange: (() => void) | null;
  oncancel: (() => void) | null;
  click(): void;
}
interface BrowserGlobals {
  document?: { createElement(tag: 'input'): FileInputLike };
  URL?: { createObjectURL(file: BrowserFile): string };
}
const browser = globalThis as BrowserGlobals;

export function createWebPhotoPicker(
  createInput: () => FileInputLike = () => browser.document!.createElement('input'),
  objectUrl: (file: BrowserFile) => string = (file) => browser.URL!.createObjectURL(file)
): PhotoPicker {
  return {
    sources: ['gallery'],
    pick() {
      return new Promise((resolve) => {
        const input = createInput();
        input.type = 'file';
        input.accept = 'image/jpeg,image/png';
        input.onchange = () => {
          const file = input.files?.[0];
          resolve(file ? { uri: objectUrl(file), name: file.name, mimeType: file.type, sizeBytes: file.size, blob: file } : null);
        };
        input.oncancel = () => resolve(null);
        input.click();
      });
    },
  };
}

export const photoPicker: PhotoPicker = createWebPhotoPicker();
