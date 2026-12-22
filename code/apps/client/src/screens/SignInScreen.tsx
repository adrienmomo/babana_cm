import React, { useRef } from 'react';
import { Image, View } from 'react-native';
import { Appear, PhoneSignIn, makeStyles } from '@babana/ui';
import { ApiError, translateApiError, type AuthState } from '@babana/api-client';
import { authClient } from '../auth';
import { APP_NAME } from '../brand';
import { SPLASH_LOGO_WIDTH } from '../components/BrandSplash';
import { t, tl, useLocale } from '@babana/i18n';

const LOGO = require('../assets/logo.png');

/**
 * Connexion par numéro de téléphone et code SMS (OTP). Toute la logique -- envoi du code, échange
 * contre le jeton applicatif, stockage sécurisé -- vit dans `@babana/api-client` et `../auth.ts` ;
 * l'interface est `PhoneSignIn` (`@babana/ui`), partagée avec l'autre app. Cet écran relie les
 * deux et ne décide de rien (invariant 3). Seul le rôle ('client') diffère d'une app à l'autre.
 */
export interface SignInScreenProps {
  /** Le routage qui suit est décidé par l'appelant à partir de `session.user` -- pas par cet
   * écran. */
  onSignedIn: (session: AuthState) => void;
}

const GENERIC_ERROR = tl('La connexion a échoué. Réessayez.');

export function describeSignInError(cause: unknown): string {
  return cause instanceof ApiError ? translateApiError(cause) : t(GENERIC_ERROR);
}

export function SignInScreen({ onSignedIn }: SignInScreenProps) {
  const styles = useStyles();
  useLocale();
  const verificationId = useRef<string | null>(null);

  return (
    <PhoneSignIn
      title={APP_NAME}
      // 29 novembre : le logo du splash, à la même taille -- le splash s'efface sur lui.
      header={
        <View style={styles.header}>
          <Appear kind="fade">
            <Image source={LOGO} resizeMode="contain" style={styles.logo} accessibilityLabel={APP_NAME} accessibilityRole="header" />
          </Appear>
        </View>
      }
      describeError={describeSignInError}
      requestCode={async (phoneNumber) => {
        const response = await authClient.requestOtp(phoneNumber, 'client');
        verificationId.current = response.verificationId;
      }}
      verifyCode={async (code) => {
        if (!verificationId.current) throw new Error('aucune demande de code en cours');
        onSignedIn(await authClient.verifyOtp(verificationId.current, code));
      }}
    />
  );
}

const useStyles = makeStyles(() => ({
  header: { alignItems: 'center', gap: 10, marginBottom: 12 },
  logo: { width: SPLASH_LOGO_WIDTH, height: (SPLASH_LOGO_WIDTH * 54) / 170 },
}));
