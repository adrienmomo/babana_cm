import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { PhoneSignIn } from '@babana/ui';
import { ApiError, translateApiError, type AuthState } from '@babana/api-client';
import { authClient, takeSessionLossNotice } from '../auth';
import { APP_NAME } from '../brand';
import { SPLASH_LOGO_WIDTH } from '../components/BrandSplash';
import { enterUp, fadeIn } from '../motion';
import { makeStyles } from '../theme';

const LOGO = require('../assets/logo.png');

/**
 * Connexion par numéro de téléphone et code SMS (OTP). Toute la logique -- envoi du code, échange
 * contre le jeton applicatif, stockage sécurisé -- vit dans `@babana/api-client` et `../auth.ts` ;
 * l'interface est `PhoneSignIn` (`@babana/ui`), partagée avec l'autre app. Cet écran relie les
 * deux et ne décide de rien (invariant 3). Seul le rôle ('driver') diffère d'une app à l'autre.
 */
export interface SignInScreenProps {
  /** Le routage qui suit est décidé par l'appelant à partir de `session.user` -- pas par cet
   * écran. */
  onSignedIn: (session: AuthState) => void;
}

const GENERIC_ERROR = 'La connexion a échoué. Réessayez.';

export function describeSignInError(cause: unknown): string {
  return cause instanceof ApiError ? translateApiError(cause) : GENERIC_ERROR;
}

export function SignInScreen({ onSignedIn }: SignInScreenProps) {
  const verificationId = useRef<string | null>(null);
  // Lu une fois, à l'arrivée sur l'écran : pourquoi la session s'est fermée (15 novembre).
  const [notice] = useState(() => takeSessionLossNotice());
  const styles = useStyles();

  return (
    <PhoneSignIn
      title={APP_NAME}
      // 29 novembre : le logo du splash, à la même taille -- le splash s'efface sur lui.
      header={
        <View style={styles.header}>
          <Animated.Image source={LOGO} resizeMode="contain" style={styles.logo} entering={fadeIn} accessibilityIgnoresInvertColors />
          <Animated.View entering={enterUp(1)}>
            <Text style={styles.subtitle} accessibilityRole="header">
              {APP_NAME}
            </Text>
          </Animated.View>
        </View>
      }
      notice={notice}
      describeError={describeSignInError}
      requestCode={async (phoneNumber) => {
        const response = await authClient.requestOtp(phoneNumber, 'driver');
        verificationId.current = response.verificationId;
      }}
      verifyCode={async (code) => {
        if (!verificationId.current) throw new Error('aucune demande de code en cours');
        onSignedIn(await authClient.verifyOtp(verificationId.current, code));
      }}
    />
  );
}

const useStyles = makeStyles((c) => ({
  header: { alignItems: 'center', gap: 10, marginBottom: 12 },
  logo: { width: SPLASH_LOGO_WIDTH, height: (SPLASH_LOGO_WIDTH * 54) / 170 },
  subtitle: { color: c.muted, fontSize: 15, fontWeight: '600', letterSpacing: 0.4 },
}));
