import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError, translateApiError } from '@babana/api-client';
import { RideReportForm } from '@babana/ui';
import { apiClient } from '../auth';
import type { ClientParamList } from '../navigation/types';
import { t, useT } from '@babana/i18n';

/**
 * « Signaler un problème » sur une course passée (RIDE-REPORT, 20 décembre), ouvert depuis
 * « Mes courses ». Le formulaire est commun aux deux apps (`@babana/ui`) ; le serveur vérifie que
 * l'appelant est bien de la course.
 */
type Props = NativeStackScreenProps<ClientParamList, 'RideReport'>;

export function RideReportScreen({ navigation, route }: Props) {
  const { rideId, rideLabel } = route.params;
  async function submit(kind: string, note: string | undefined): Promise<string | null> {
    try {
      await apiClient.request('reportRideProblem', { pathParams: { id: rideId }, body: { kind, ...(note ? { note } : {}) } });
      return null;
    } catch (error) {
      return error instanceof ApiError ? translateApiError(error) : t("Le signalement n'a pas pu être envoyé. Vérifiez votre connexion et réessayez.");
    }
  }
  return <RideReportForm role="client" rideLabel={rideLabel} onSubmit={submit} onDone={() => navigation.goBack()} />;
}
