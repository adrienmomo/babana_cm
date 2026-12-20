import { ApiError, translateApiError } from '@babana/api-client';
import { apiClient } from './auth';
import { getCurrentPosition } from './location';
import { pendingIncidentQueue } from './incidentQueue';
import { t } from '@babana/i18n';

/**
 * Alerter l'agence depuis la course (RIDE-CHECK, 20 décembre : « J'ai besoin d'aide » en réponse à
 * « Tout va bien ? ») -- le même chemin que le bouton Urgence (L8-04) : la position et l'heure
 * d'origine en file locale AVANT l'envoi, rejouées par `EmergencyButton` si le réseau manque.
 */
export type IncidentAlertOutcome = { status: 'sent' } | { status: 'queued' } | { status: 'error'; message: string };

export async function raiseIncidentAlert(rideId: string): Promise<IncidentAlertOutcome> {
  const location = await getCurrentPosition();
  if (location.status !== 'success') return { status: 'error', message: t('Position indisponible -- réessayez.') };
  const trigger = await pendingIncidentQueue.enqueue({
    rideId,
    latitude: location.position.latitude,
    longitude: location.position.longitude,
    triggeredAt: new Date().toISOString(),
  });
  try {
    await apiClient.request('triggerIncident', {
      pathParams: { id: trigger.rideId },
      body: { latitude: trigger.latitude, longitude: trigger.longitude, triggeredAt: trigger.triggeredAt },
      idempotencyKey: trigger.idempotencyKey,
    });
    await pendingIncidentQueue.remove(trigger.idempotencyKey);
    return { status: 'sent' };
  } catch (error) {
    if (error instanceof ApiError) {
      await pendingIncidentQueue.remove(trigger.idempotencyKey);
      return { status: 'error', message: translateApiError(error) };
    }
    return { status: 'queued' };
  }
}
