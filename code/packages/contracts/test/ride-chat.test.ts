import assert from 'node:assert/strict';
import { test } from 'node:test';
import { http, realtime } from '../src';

const rideId = '11111111-2222-4333-8444-555555555555';
const id = '77777777-2222-4333-8444-555555555555';
const emittedAt = '2026-12-14T14:30:00Z';

test('le contrat accepte un texte ou un raccourci et rejette les charges ambiguës', () => {
  assert.deepEqual(http.SendRideChatSchema.parse({ text: ' Bonjour ' }), { text: 'Bonjour' });
  assert.ok(http.SendRideChatSchema.safeParse({ code: 'client_at_pickup' }).success);
  for (const invalid of [{ text: '' }, { text: 'x'.repeat(1001) }, { text: 'x', code: 'client_at_pickup' }, { code: 'unknown' }]) {
    assert.equal(http.SendRideChatSchema.safeParse(invalid).success, false);
  }
  assert.equal(http.HTTP_ENDPOINTS.rideChat.requiresAuth, true);
  assert.equal(http.HTTP_ENDPOINTS.sendRideChat.requiresAuth, true);
});

test('historique paginé lisible après clôture, avec texte et message rapide', () => {
  const page = http.RideChatSchema.parse({
    interlocutor: 'Chauffeur',
    nextBefore: 42,
    writable: false,
    messages: [
      { id: 42, from: 'client', text: 'Bonjour', code: null, sentAt: emittedAt },
      { id: 43, from: 'driver', text: null, code: 'driver_on_my_way', sentAt: emittedAt },
    ],
  });
  assert.equal(page.writable, false);
  assert.deepEqual(page.messages.map((message) => message.id), [42, 43]);
});

test('les événements de saisie sont éphémères et ne contiennent pas le brouillon', () => {
  assert.deepEqual(realtime.ClientToServerMessageSchema.parse({
    type: 'chat.typing', id, emittedAt, payload: { rideId, active: true, text: 'brouillon privé' },
  }).payload, { rideId, active: true });
  assert.ok(realtime.ServerToClientMessageSchema.safeParse({
    type: 'chat.peer.typing', id, emittedAt, payload: { rideId, active: false },
  }).success);
  assert.ok(realtime.ServerToClientMessageSchema.safeParse({
    type: 'chat.updated', id, emittedAt, payload: { rideId, from: 'client' },
  }).success);
});
