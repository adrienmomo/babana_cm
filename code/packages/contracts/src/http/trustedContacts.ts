import { z } from 'zod';

/**
 * Contacts de confiance du client (TRUSTED-CONTACTS, 20 décembre) : les proches à qui il envoie le
 * lien de suivi de sa course d'un geste (WhatsApp ou SMS, depuis son téléphone -- le serveur
 * n'envoie aucun SMS). Le premier est son contact d'urgence, recopié sur un incident (L8-04).
 * Nombre plafonné par le serveur (`babana.trusted_contacts_max`). Un chauffeur n'en a pas (401).
 *
 * GET /me/trusted-contacts -- dans l'ordre d'ajout.
 * POST /me/trusted-contacts -- `{ name, phone }` ; le numéro est normalisé au format international
 *   (+237…, 00… devient +…) ; 201 `{ contact }`.
 * POST /me/trusted-contacts/{id}/delete -- la liste à jour.
 */
export const TrustedContactSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  /** Format international (E.164). */
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});
export type TrustedContact = z.infer<typeof TrustedContactSchema>;

export const TrustedContactsResponseSchema = z.object({ contacts: z.array(TrustedContactSchema) });
export type TrustedContactsResponse = z.infer<typeof TrustedContactsResponseSchema>;

export const AddTrustedContactRequestSchema = z.object({
  name: z.string().trim().min(1).max(40),
  phone: z.string().trim().min(1).max(30),
});
export type AddTrustedContactRequest = z.infer<typeof AddTrustedContactRequestSchema>;

export const AddTrustedContactResponseSchema = z.object({ contact: TrustedContactSchema });
export type AddTrustedContactResponse = z.infer<typeof AddTrustedContactResponseSchema>;

export const TrustedContactsErrors = [] as const;
export const AddTrustedContactErrors = ['TRUSTED_CONTACTS_LIMIT_REACHED'] as const;
export const DeleteTrustedContactErrors = ['TRUSTED_CONTACT_NOT_FOUND'] as const;

const MAMAN: TrustedContact = { id: 1, name: 'Maman', phone: '+237699112233' };

export const trustedContactsResponseExample: TrustedContactsResponse = { contacts: [MAMAN] };
export const addTrustedContactRequestExample: AddTrustedContactRequest = { name: 'Maman', phone: '+237 699 11 22 33' };
export const addTrustedContactResponseExample: AddTrustedContactResponse = { contact: MAMAN };
