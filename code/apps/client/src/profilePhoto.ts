import { createProfilePhotoUploader, type ProfilePhotoUploader } from '@babana/api-client';
import { API_BASE_URL } from '../config';
import { authClient } from './auth';

/**
 * Envoi de la photo de profil (13 décembre), à part des écrans -- même câblage que les pièces de
 * l'app Chauffeur (`apps/driver/src/onboarding.ts`) : corps multipart, renouvellement transparent
 * du jeton, une déconnexion propre si le renouvellement échoue.
 */
export const profilePhotoUploader: ProfilePhotoUploader = createProfilePhotoUploader({
  baseUrl: API_BASE_URL,
  getAccessToken: () => authClient.getAccessToken(),
  refreshAccessToken: async () => {
    try {
      await authClient.refresh();
    } catch (error) {
      await authClient.handleRefreshFailure();
      throw error;
    }
  },
});
