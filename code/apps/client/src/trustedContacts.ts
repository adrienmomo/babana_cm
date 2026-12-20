import type { http } from '@babana/contracts';
import { apiClient } from './auth';
import { t } from '@babana/i18n';

/**
 * Contacts de confiance (TRUSTED-CONTACTS, 20 décembre) : gardés par le serveur (`/me/trusted-
 * contacts`), le premier est le contact d'urgence d'un incident. Le lien de suivi part depuis le
 * téléphone du client -- WhatsApp ou SMS déjà rédigé --, jamais par un SMS du serveur.
 */
export async function fetchTrustedContacts(): Promise<http.TrustedContact[]> {
  const response = (await apiClient.request('trustedContacts')) as http.TrustedContactsResponse;
  return response.contacts;
}

export async function addTrustedContact(body: http.AddTrustedContactRequest): Promise<http.TrustedContact> {
  const response = (await apiClient.request('addTrustedContact', { body })) as http.AddTrustedContactResponse;
  return response.contact;
}

export async function deleteTrustedContact(id: number): Promise<http.TrustedContact[]> {
  const response = (await apiClient.request('deleteTrustedContact', { pathParams: { id: String(id) } })) as http.TrustedContactsResponse;
  return response.contacts;
}

export function shareMessage(url: string): string {
  return t('Je suis en route avec Babana. Suivez mon trajet en direct : {url}', { url });
}

/** WhatsApp, conversation ouverte sur ce contact, message déjà écrit. */
export function whatsappShareUrl(phone: string, url: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(shareMessage(url))}`;
}

/** SMS déjà rédigé, envoyé par le client depuis son forfait. */
export function smsShareUrl(phone: string, url: string): string {
  return `sms:${phone}?body=${encodeURIComponent(shareMessage(url))}`;
}
