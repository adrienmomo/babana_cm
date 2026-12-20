import { z } from 'zod';

/**
 * GET /support (HELP, 20 décembre) -- l'aide des deux apps : comment joindre l'agence (réglé dans
 * le back-office, Paramètres > Babana > Assistance ; `null` quand ce n'est pas réglé, la ligne
 * n'apparaît pas) et les questions fréquentes de l'appelant (passager ou chauffeur, d'après son
 * compte), rédigées par l'agence.
 */
export const SupportResponseSchema = z.object({
  contact: z.object({
    /** Format international (+237…). */
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
    hours: z.string().nullable(),
  }),
  faq: z.array(z.object({ id: z.number().int().positive(), question: z.string().min(1), answer: z.string().min(1) })),
});
export type SupportResponse = z.infer<typeof SupportResponseSchema>;

export const SupportErrors = [] as const;

export const supportResponseExample: SupportResponse = {
  contact: { phone: '+237699000000', whatsapp: '+237699000000', hours: 'Tous les jours, 6 h – 22 h' },
  faq: [{ id: 1, question: 'Comment payer ?', answer: "Vous payez le chauffeur en espèces à l'arrivée." }],
};
