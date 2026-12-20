import React from 'react';
import { Linking, Share } from 'react-native';
import { act, create } from 'react-test-renderer';
import { TrustedContactShare } from '../TrustedContactShare';
import { smsShareUrl, whatsappShareUrl } from '../../trustedContacts';

jest.mock('../../auth', () => ({ apiClient: { request: jest.fn() } }));

// TRUSTED-CONTACTS (20 décembre) : le lien part du téléphone du client, jamais d'un SMS du serveur.
const URL = 'https://babana.dev/suivi/abc';

test('les liens WhatsApp et SMS portent le numéro et le message avec le lien', () => {
  expect(whatsappShareUrl('+237 699 11 22 33', URL)).toBe(
    `https://wa.me/237699112233?text=${encodeURIComponent(`Je suis en route avec Babana. Suivez mon trajet en direct : ${URL}`)}`
  );
  expect(smsShareUrl('+237699112233', URL)).toMatch(/^sms:\+237699112233\?body=Je%20suis%20en%20route/);
});

test('un geste par contact ; « Autre application » ouvre le sélecteur natif', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  let root!: ReturnType<typeof create>;
  await act(async () => {
    root = create(<TrustedContactShare url={URL} contacts={[{ id: 1, name: 'Maman', phone: '+237699112233' }]} />);
  });
  const press = (id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string').props.onPress();
  await act(async () => press('trusted-share-1-whatsapp'));
  expect(openURL).toHaveBeenLastCalledWith(whatsappShareUrl('+237699112233', URL));
  await act(async () => press('trusted-share-1-sms'));
  expect(openURL).toHaveBeenLastCalledWith(smsShareUrl('+237699112233', URL));
  await act(async () => press('trusted-share-other'));
  expect(share).toHaveBeenCalledWith({ message: expect.stringContaining(URL) });
  openURL.mockRestore();
  share.mockRestore();
});
