import React from 'react';
import { AppState, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { RideConversation } from '@babana/ui';

it('confirme la lecture du dernier message reçu, sans marquer ses propres messages', async () => {
  const previous = AppState.currentState;
  AppState.currentState = 'active';
  const markRead = jest.fn(async () => {});
  const sentAt = '2026-12-14T14:30:00Z';
  const load = jest.fn(async () => ({
    messages: [
      { id: 4, from: 'client' as const, text: 'Bonjour', code: null, sentAt },
      { id: 5, from: 'driver' as const, text: 'J’arrive', code: null, sentAt },
    ], nextBefore: null, writable: true, interlocutor: 'Client de test',
  }));
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<RideConversation role="driver" close={jest.fn()} load={load} send={jest.fn()}
        options={[]} labels={{}} subscribe={() => () => undefined} typing={jest.fn()} markRead={markRead} />);
    });
    expect(markRead).toHaveBeenCalledTimes(1);
    expect(markRead).toHaveBeenCalledWith(4);
  } finally {
    await act(async () => { root?.unmount(); });
    AppState.currentState = previous;
  }
});

it('monte la conversation exportée par le paquet partagé et affiche la saisie après chargement', async () => {
  const load = jest.fn(async () => ({
    messages: [], nextBefore: null, writable: true, interlocutor: 'Client de test',
  }));
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(
      <RideConversation role="driver" close={jest.fn()} load={load} send={jest.fn()}
        options={[]} labels={{}} subscribe={() => () => undefined} typing={jest.fn()} />,
    );
  });
  try {
    expect(load).toHaveBeenCalledTimes(1);
    expect(root.root.findByType(TextInput).props.accessibilityLabel).toBe('Votre message');
  } finally {
    await act(async () => { root.unmount(); });
  }
});
