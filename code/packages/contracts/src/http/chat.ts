import { z } from 'zod';
import { QuickMessageCodeSchema } from '../realtime/client-to-server';
import { IsoDateTimeSchema } from './common';

export const SendRideChatSchema = z.union([
  z.object({ text: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ code: QuickMessageCodeSchema }).strict(),
]);

export const RideChatMessageSchema = z.object({
  id: z.number().int().positive(),
  from: z.enum(['client', 'driver']),
  text: z.string().nullable(),
  code: QuickMessageCodeSchema.nullable(),
  sentAt: IsoDateTimeSchema,
});

export const RideChatSchema = z.object({
  messages: z.array(RideChatMessageSchema),
  nextBefore: z.number().int().positive().nullable(),
  writable: z.boolean(),
  unread: z.number().int().nonnegative().default(0),
  interlocutor: z.string().nullable(),
});
export const MarkRideChatReadSchema = z.object({ through: z.number().int().positive().max(2147483647) });
export const RideChatUnreadSchema = z.object({ unread: z.number().int().nonnegative() });

export type RideChatMessage = z.infer<typeof RideChatMessageSchema>;
export type RideChat = z.infer<typeof RideChatSchema>;
