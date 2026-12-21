import { z } from 'zod';

/**
 * « Se former » dans Babana Pro (TRAINING, 21 décembre) : les fiches de formation que l'agence
 * rédige dans le back-office (Babana > Formation des chauffeurs), dans l'ordre qu'elle a choisi et
 * dans la langue du chauffeur -- le français quand l'agence n'a pas écrit l'anglais.
 */
export const TrainingCardSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  body: z.string().min(1),
  /** Le chauffeur a touché « J'ai compris ». */
  read: z.boolean(),
});
export type TrainingCard = z.infer<typeof TrainingCardSchema>;

/** GET /drivers/me/training */
export const TrainingResponseSchema = z.object({ cards: z.array(TrainingCardSchema) });
export type TrainingResponse = z.infer<typeof TrainingResponseSchema>;

export const TrainingErrors = [] as const;

export const trainingResponseExample: TrainingResponse = {
  cards: [
    { id: 1, title: 'Le casque, pour vous et pour le client', body: 'Chaque moto porte un casque pour le passager.', read: true },
    { id: 2, title: 'Encaisser la course', body: 'Recevez le montant en espèces, puis confirmez-le.', read: false },
  ],
};

/** POST /drivers/me/training/{id}/read -- « J'ai compris ». Un second appel ne change rien. */
export const MarkTrainingReadResponseSchema = z.object({ card: TrainingCardSchema });
export type MarkTrainingReadResponse = z.infer<typeof MarkTrainingReadResponseSchema>;

/** Fiche inconnue ou archivée par l'agence entre-temps. */
export const MarkTrainingReadErrors = ['TRAINING_CARD_NOT_FOUND'] as const;

export const markTrainingReadResponseExample: MarkTrainingReadResponse = {
  card: { id: 2, title: 'Encaisser la course', body: 'Recevez le montant en espèces, puis confirmez-le.', read: true },
};
