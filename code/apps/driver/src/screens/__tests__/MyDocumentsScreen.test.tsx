import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { http } from '@babana/contracts';

// « Mes documents » (20 décembre) : la liste quitte le profil pour un écran à part. Tests repris
// tels quels du profil.
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { MyDocumentsScreen, documentsSummary } from '../MyDocumentsScreen';
import { documentSlots } from '../onboarding/state';

function doc(overrides: Partial<http.DriverDocument>): http.DriverDocument {
  return {
    id: 1,
    documentType: 'license',
    verificationStatus: 'verified',
    rejectionReason: null,
    expiresOn: '2027-03-12',
    uploadedAt: '2026-09-01T10:00:00Z',
    ...overrides,
  };
}

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
});

async function renderDocuments() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<MyDocumentsScreen navigation={{} as never} route={{ key: 'MyDocuments', name: 'MyDocuments' } as never} />);
  });
  roots.push(root);
  return root;
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

describe('MyDocumentsScreen', () => {
  it('« Mes documents » : chaque pièce avec son état et, pour le permis, sa date d’expiration', async () => {
    mockRequest.mockResolvedValue({
      documents: [doc({}), doc({ id: 2, documentType: 'id_card', expiresOn: null })],
    });
    const root = await renderDocuments();

    expect(mockRequest).toHaveBeenCalledWith('listDriverDocuments');
    const license = root.root.findByProps({ testID: 'account-document-license' });
    const idCard = root.root.findByProps({ testID: 'account-document-id_card' });
    const textsOf = (node: typeof license) =>
      node.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');
    expect(textsOf(license)).toContain('Permis de conduire');
    expect(textsOf(license)).toContain('Validé');
    expect(textsOf(license)).toContain('expire le 12/03/2027');
    expect(textsOf(idCard)).toContain("Pièce d'identité");
    expect(textsOf(idCard)).toContain('Validé');
    expect(textsOf(idCard)).not.toContain('expire');
  });

  it('un document refusé dit son motif', async () => {
    mockRequest.mockResolvedValue({
      documents: [doc({ verificationStatus: 'rejected', rejectionReason: 'Photo illisible' })],
    });
    const root = await renderDocuments();

    expect(texts(root)).toContain('Refusé');
    expect(texts(root)).toContain('Photo illisible');
  });

  it('hors connexion, la section des documents le dit au lieu de rester vide', async () => {
    mockRequest.mockRejectedValue(new TypeError('Network request failed'));
    const root = await renderDocuments();

    expect(root.root.findAllByProps({ testID: 'account-documents-error' }).length).toBeGreaterThan(0);
    expect(texts(root)).toContain('Documents indisponibles pour le moment');
  });


  it('hors connexion, « Toucher pour réessayer » relance la lecture', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ documents: [doc({})] });
    const root = await renderDocuments();
    await act(async () => {
      root.root.find((n) => n.props.testID === 'account-documents-error' && typeof n.type !== 'string').props.onPress();
    });
    expect(root.root.findAllByProps({ testID: 'account-document-license' }).length).toBeGreaterThan(0);
  });
});

describe('documentsSummary (ligne du profil)', () => {
  it('ce qui demande une action d’abord, puis ce qui attend, rien quand tout est validé', () => {
    expect(documentsSummary(documentSlots([doc({ verificationStatus: 'rejected' })]))).toBe('À compléter');
    expect(documentsSummary(documentSlots([doc({})]))).toBe('À compléter'); // pièce d'identité et photo absentes
    const all = (status: http.DriverDocument['verificationStatus']) =>
      documentSlots([doc({ verificationStatus: status }), doc({ id: 2, documentType: 'id_card', verificationStatus: status }), doc({ id: 3, documentType: 'profile_photo', verificationStatus: status })]);
    expect(documentsSummary(all('pending'))).toBe('En vérification');
    expect(documentsSummary(all('verified'))).toBeNull();
  });
});
