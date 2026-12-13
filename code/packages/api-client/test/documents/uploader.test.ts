import { http } from '@babana/contracts';
import { createDriverAudioUploader, createDriverDocumentUploader, createProfilePhotoUploader } from '../../src/documents';
import { ApiError } from '../../src/http/errors';

/** `FormData` minimal -- Node en fournit un global, mais on veut inspecter ce qui a été
 * appended sans dépendre de son itérateur exact. */
class FakeFormData {
  readonly entries: Array<[string, unknown]> = [];
  append(name: string, value: unknown): void {
    this.entries.push([name, value]);
  }
}

function okResponse(body: unknown): Response {
  return { ok: true, status: 201, json: () => Promise.resolve(body) } as unknown as Response;
}
function errorResponse(status: number, code: string): Response {
  return {
    ok: false,
    status,
    json: () => Promise.resolve({ error: { code, message: 'x', details: null } }),
  } as unknown as Response;
}

const LICENSE = {
  documentType: 'license' as const,
  file: { uri: 'file:///tmp/permis.jpg', name: 'permis.jpg', mimeType: 'image/jpeg' },
  expiresOn: '2030-01-01',
};

describe('createDriverDocumentUploader (L6-15)', () => {
  it('poste un multipart avec le fichier, le type déclaré et la date d’expiration', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      okResponse({ id: 7, documentType: 'license', verificationStatus: 'pending' })
    );
    const uploader = createDriverDocumentUploader({
      baseUrl: 'https://api.test/',
      getAccessToken: () => 'tok',
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });

    const result = await uploader.upload(LICENSE);

    expect(result).toEqual({ id: 7, documentType: 'license', verificationStatus: 'pending' });
    const [calledUrl, init] = fetchImpl.mock.calls[0];
    expect(calledUrl).toBe('https://api.test/api/v1/driver/documents');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    // fetch pose lui-même le Content-Type multipart -- on ne doit pas l'avoir forcé.
    expect(init.headers['Content-Type']).toBeUndefined();
    const form = init.body as unknown as FakeFormData;
    expect(form.entries).toEqual([
      ['documentType', 'license'],
      ['contentType', 'image/jpeg'],
      ['expiresOn', '2030-01-01'],
      ['file', { uri: 'file:///tmp/permis.jpg', name: 'permis.jpg', type: 'image/jpeg' }],
    ]);
  });

  it('n’ajoute pas expiresOn pour une pièce d’identité', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      okResponse({ id: 8, documentType: 'id_card', verificationStatus: 'pending' })
    );
    const uploader = createDriverDocumentUploader({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });

    await uploader.upload({
      documentType: 'id_card',
      file: { uri: 'file:///tmp/cni.png', name: 'cni.png', mimeType: 'image/png' },
    });

    const form = fetchImpl.mock.calls[0][1].body as unknown as FakeFormData;
    expect(form.entries.map(([k]) => k)).toEqual(['documentType', 'contentType', 'file']);
  });

  it('traduit une erreur métier en ApiError sans réessayer', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(400, 'DOCUMENT_TYPE_MISMATCH'));
    const uploader = createDriverDocumentUploader({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });

    await expect(uploader.upload(LICENSE)).rejects.toMatchObject({
      constructor: ApiError,
      code: 'DOCUMENT_TYPE_MISMATCH',
      status: 400,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('renouvelle le jeton une fois puis rejoue sur TOKEN_EXPIRED', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(errorResponse(401, 'TOKEN_EXPIRED'))
      .mockResolvedValueOnce(okResponse({ id: 9, documentType: 'license', verificationStatus: 'pending' }));
    const refreshAccessToken = jest.fn().mockResolvedValue(undefined);
    const uploader = createDriverDocumentUploader({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      refreshAccessToken,
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });

    const result = await uploader.upload(LICENSE);

    expect(result.id).toBe(9);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('sans refreshAccessToken, TOKEN_EXPIRED remonte tel quel', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(401, 'TOKEN_EXPIRED'));
    const uploader = createDriverDocumentUploader({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });

    await expect(uploader.upload(LICENSE)).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('createDriverAudioUploader (28 novembre)', () => {
  const INPUT = {
    file: { uri: 'file:///data/audio/rec.m4a', name: 'rec.m4a', mimeType: 'audio/mp4' },
    clientId: 'rec-1',
    recordedAt: '2026-11-28T10:00:00.000Z',
    durationSeconds: 42,
    rideId: null as string | null,
  };

  function uploader(fetchImpl: jest.Mock, refreshAccessToken?: () => Promise<unknown>) {
    return createDriverAudioUploader({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      refreshAccessToken,
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });
  }

  it('poste le fichier et ses champs ; rideId seulement pendant une course', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse({ id: 3, clientId: 'rec-1', recordedAt: '2026-11-28T10:00:00+00:00' }));
    await uploader(fetchImpl).upload(INPUT);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.test/api/v1/drivers/me/audio-recordings');
    expect((init.body as unknown as FakeFormData).entries).toEqual([
      ['contentType', 'audio/mp4'],
      ['clientId', 'rec-1'],
      ['recordedAt', '2026-11-28T10:00:00.000Z'],
      ['durationSeconds', '42'],
      ['file', { uri: 'file:///data/audio/rec.m4a', name: 'rec.m4a', type: 'audio/mp4' }],
    ]);

    await uploader(fetchImpl).upload({ ...INPUT, rideId: 'ride-9' });
    expect((fetchImpl.mock.calls[1][1].body as unknown as FakeFormData).entries).toContainEqual(['rideId', 'ride-9']);
  });

  it('un refus du serveur remonte en ApiError ; un jeton expiré est renouvelé une fois', async () => {
    const refused = jest.fn().mockResolvedValue(errorResponse(400, 'DOCUMENT_TYPE_MISMATCH'));
    await expect(uploader(refused).upload(INPUT)).rejects.toBeInstanceOf(ApiError);

    const refresh = jest.fn().mockResolvedValue(undefined);
    const expiredThenOk = jest
      .fn()
      .mockResolvedValueOnce(errorResponse(401, 'TOKEN_EXPIRED'))
      .mockResolvedValueOnce(okResponse({ id: 3, clientId: 'rec-1', recordedAt: '2026-11-28T10:00:00+00:00' }));
    await expect(uploader(expiredThenOk, refresh).upload(INPUT)).resolves.toMatchObject({ id: 3 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('createProfilePhotoUploader (13 décembre)', () => {
  const PHOTO = { uri: 'file:///tmp/moi.jpg', name: 'moi.jpg', mimeType: 'image/jpeg' };

  function uploaderWith(fetchImpl: jest.Mock, refreshAccessToken?: () => Promise<unknown>) {
    return createProfilePhotoUploader({
      baseUrl: 'https://api.test/',
      getAccessToken: () => 'tok',
      refreshAccessToken,
      fetchImpl,
      formDataImpl: FakeFormData as unknown as { new (): FormData },
    });
  }

  it('poste la photo et son type déclaré vers /me/photo, et rend le profil à jour', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse(http.setMyPhotoResponseExample));

    const user = await uploaderWith(fetchImpl).upload(PHOTO);

    expect(user.photoUrl).toBe(http.setMyPhotoResponseExample.photoUrl);
    const [calledUrl, init] = fetchImpl.mock.calls[0];
    expect(calledUrl).toBe('https://api.test/api/v1/me/photo');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(init.headers['Content-Type']).toBeUndefined();
    expect((init.body as unknown as FakeFormData).entries).toEqual([
      ['contentType', 'image/jpeg'],
      ['file', { uri: 'file:///tmp/moi.jpg', name: 'moi.jpg', type: 'image/jpeg' }],
    ]);
  });

  it('dans un navigateur, envoie le fichier choisi lui-même', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse(http.setMyPhotoResponseExample));
    const blob = new Blob(['x'], { type: 'image/png' });

    await uploaderWith(fetchImpl).upload({ uri: 'blob:moi', name: 'moi.png', mimeType: 'image/png', blob });

    const form = fetchImpl.mock.calls[0][1].body as unknown as FakeFormData;
    expect(form.entries).toEqual([
      ['contentType', 'image/png'],
      ['file', blob],
    ]);
  });

  it('traduit PHOTO_NOT_EDITABLE en ApiError', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(403, 'PHOTO_NOT_EDITABLE'));

    await expect(uploaderWith(fetchImpl).upload(PHOTO)).rejects.toMatchObject({ code: 'PHOTO_NOT_EDITABLE', status: 403 });
  });

  it('renouvelle le jeton une fois puis rejoue sur TOKEN_EXPIRED', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(errorResponse(401, 'TOKEN_EXPIRED'))
      .mockResolvedValueOnce(okResponse(http.setMyPhotoResponseExample));
    const refresh = jest.fn().mockResolvedValue(undefined);

    await uploaderWith(fetchImpl, refresh).upload(PHOTO);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
