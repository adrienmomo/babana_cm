import { http, realtime } from '@babana/contracts';
import { setLocale, translationsOf } from '@babana/i18n';
import '../../src/i18n';
import { ApiError, translateApiError, userMessage, USER_MESSAGES } from '../../src/http/errors';
import { QUICK_MESSAGE_LABELS, quickMessageLabels } from '../../src/realtime/quickMessages';
import { EN_USER_MESSAGES } from '../../src/i18n/en';

describe('USER_MESSAGES (L6-03, critère 4)', () => {
  it('a une phrase pour chaque code du catalogue C-01', () => {
    for (const code of http.ErrorCode.options) {
      expect(typeof USER_MESSAGES[code]).toBe('string');
      expect(USER_MESSAGES[code].length).toBeGreaterThan(0);
    }
  });

  it("aucune phrase ne contient de jargon technique ('back-office', 'idempotence', 'HTTP')", () => {
    const jargon = /back-office|idempoten|HTTP|API|JSON/i;
    for (const code of http.ErrorCode.options) {
      expect(USER_MESSAGES[code]).not.toMatch(jargon);
    }
  });
});

describe('translateApiError (L6-03, critères 4 et 5)', () => {
  it('traduit un code connu par sa phrase française', () => {
    const error = new ApiError('DRIVER_ALREADY_TAKEN', 'technical message', 409);
    expect(translateApiError(error)).toBe(USER_MESSAGES.DRIVER_ALREADY_TAKEN);
  });

  it('un code inconnu produit le message générique, jamais le code brut (critère 5)', () => {
    const error = new ApiError('SOME_FUTURE_CODE' as http.ErrorCode, 'technical message', 500);
    const message = translateApiError(error);
    expect(message).not.toContain('SOME_FUTURE_CODE');
    expect(message.length).toBeGreaterThan(0);
  });
});

describe('I18N-EN — en anglais', () => {
  afterEach(() => setLocale('fr'));

  it('chaque phrase et chaque message rapide a sa traduction, sans jargon', () => {
    const english = translationsOf('en');
    const jargon = /back-office|idempoten|HTTP|API|JSON/i;
    for (const code of http.ErrorCode.options) {
      expect(english[USER_MESSAGES[code]]).toBe(EN_USER_MESSAGES[code]);
      expect(EN_USER_MESSAGES[code]).not.toMatch(jargon);
    }
    for (const code of realtime.QuickMessageCodeSchema.options) {
      expect(english[QUICK_MESSAGE_LABELS[code]]).toBeTruthy();
    }
  });

  it('translateApiError et userMessage suivent la langue courante', () => {
    setLocale('en');
    expect(translateApiError(new ApiError('DRIVER_ALREADY_TAKEN', 'x', 409))).toBe(
      'This driver has just been picked by someone else.'
    );
    expect(translateApiError(new ApiError('SOME_FUTURE_CODE' as http.ErrorCode, 'x', 500))).toMatch(/^Something unexpected/);
    expect(userMessage('NO_DRIVER_AVAILABLE')).toBe('No driver is available right now.');
    expect(quickMessageLabels().driver_outside).toBe("I'm outside");
  });
});
