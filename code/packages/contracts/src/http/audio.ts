import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * POST /drivers/me/audio-recordings (28 novembre) : un enregistrement audio du centre de sécurité,
 * en multipart/form-data, comme le selfie -- champs `file` (audio/mp4, `.m4a`), `contentType`,
 * `clientId` (identifiant posé par le téléphone : un renvoi après coupure retrouve le même
 * enregistrement), `recordedAt` (ISO 8601 avec fuseau), `durationSeconds`, et `rideId` pendant une
 * course. La taille maximale est un paramètre (`babana.audio_recording_max_bytes`).
 */
export const UploadDriverAudioRecordingResponseSchema = z.object({
  id: z.number().int(),
  clientId: z.string(),
  recordedAt: IsoDateTimeSchema,
});
export type UploadDriverAudioRecordingResponse = z.infer<typeof UploadDriverAudioRecordingResponseSchema>;

export const UploadDriverAudioRecordingErrors = [
  'VALIDATION_ERROR',
  'DOCUMENT_TYPE_MISMATCH',
  'RIDE_NOT_OWNED',
  'UNAUTHORIZED',
] as const;

export const uploadDriverAudioRecordingResponseExample: UploadDriverAudioRecordingResponse = {
  id: 7,
  clientId: '0f8e2c1a-5b7d-4e2f-9a3c-1d2e3f4a5b6c',
  recordedAt: '2026-11-28T10:00:00+00:00',
};
