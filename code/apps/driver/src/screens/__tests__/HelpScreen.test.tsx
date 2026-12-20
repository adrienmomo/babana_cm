import React from 'react';
import { Linking, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// « Aide » (HELP, 20 décembre) : contacts de l'agence et questions fréquentes, tels que le back-office les règle.
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { HelpScreen } from '../HelpScreen';

const SUPPORT = {
  contact: { phone: '+237 690 00 09 99', whatsapp: '+237690000999', hours: 'Tous les jours, 6 h – 22 h' },
  faq: [
    { id: 1, question: 'Comment payer ?', answer: "En espèces, à l'arrivée." },
    { id: 2, question: 'Puis-je annuler ?', answer: 'Oui.' },
  ],
};

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
});

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<HelpScreen navigation={{} as never} route={{ key: 'h', name: 'Help' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const all = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('appeler et écrire sur WhatsApp ouvrent le composeur et WhatsApp, avec le numéro réglé', async () => {
  mockRequest.mockResolvedValue(SUPPORT);
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const root = await render();
  expect(mockRequest).toHaveBeenCalledWith('support');
  await act(async () => byId(root, 'support-call').props.onPress());
  expect(openURL).toHaveBeenCalledWith('tel:+237690000999');
  await act(async () => byId(root, 'support-whatsapp').props.onPress());
  expect(openURL).toHaveBeenLastCalledWith('https://wa.me/237690000999');
  expect(byId(root, 'support-hours').props.children).toBe('Tous les jours, 6 h – 22 h');
  openURL.mockRestore();
});

test('un contact non réglé n’a pas de bouton ; aucun : le dire', async () => {
  mockRequest.mockResolvedValue({ ...SUPPORT, contact: { phone: null, whatsapp: '+237690000999', hours: null } });
  const root = await render();
  expect(all(root, 'support-call')).toHaveLength(0);
  expect(all(root, 'support-whatsapp').length).toBeGreaterThan(0);
  await act(async () => root.unmount());
  mockRequest.mockResolvedValue({ ...SUPPORT, contact: { phone: null, whatsapp: null, hours: null } });
  const none = await render();
  expect(all(none, 'support-contact-none').length).toBeGreaterThan(0);
});

test('les réponses se déplient une à une', async () => {
  mockRequest.mockResolvedValue(SUPPORT);
  const root = await render();
  expect(texts(root)).toContain('Comment payer ?');
  expect(all(root, 'faq-1-answer')).toHaveLength(0);
  await act(async () => byId(root, 'faq-1').props.onPress());
  expect(texts(root)).toContain("En espèces, à l'arrivée.");
  await act(async () => byId(root, 'faq-2').props.onPress());
  expect(all(root, 'faq-1-answer')).toHaveLength(0);
  expect(all(root, 'faq-2-answer').length).toBeGreaterThan(0);
});

test('hors connexion : un message, et un appui relance', async () => {
  mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(SUPPORT);
  const root = await render();
  expect(texts(root)).toContain('L’aide n’a pas pu être chargée');
  await act(async () => byId(root, 'help-error').props.onPress());
  expect(texts(root)).toContain('Comment payer ?');
});
