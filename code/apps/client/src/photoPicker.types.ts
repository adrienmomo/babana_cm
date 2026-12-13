/**
 * Choix de la photo de profil (13 décembre) : appareil photo ou galerie sur le téléphone
 * (`photoPicker.ts`), sélecteur de fichiers dans un navigateur (`photoPicker.web.ts`). L'écran ne
 * connaît que cette forme -- la différence de plateforme vit ici, pas dans le profil.
 */
export type PhotoSource = 'camera' | 'gallery';

export interface PickedPhoto {
  /** URI locale du fichier (réduit à la prise sur le téléphone). */
  uri: string;
  name: string;
  mimeType: string;
  /** Taille en octets -- l'écran refuse au-dessus du plafond configuré, sans rien envoyer. */
  sizeBytes: number;
  /** Le fichier lui-même, dans un navigateur ; absent sur le téléphone. */
  blob?: Blob;
}

export interface PhotoPicker {
  /** Les sources offertes ici : une seule, et le bouton l'ouvre directement. */
  readonly sources: readonly PhotoSource[];
  /** La photo choisie, ou `null` si la personne a renoncé. Lève si le sélecteur échoue. */
  pick(options: { source: PhotoSource; maxBytes: number }): Promise<PickedPhoto | null>;
}
