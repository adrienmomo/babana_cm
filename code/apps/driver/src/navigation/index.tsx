import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AuthGate, PlaceholderScreen, type SessionState } from '@babana/navigation';
import { ApiError, type AuthState, type AuthUser } from '@babana/api-client';
import { apiClient, authClient, dismissClientAccount, onSessionLost } from '../auth';
import { languagePreference } from '../language';
import { APP_NAME } from '../brand';
import { bootstrap } from '../bootstrap';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { RideChatNotice } from '../components/RideChat';
import { SignInScreen } from '../screens/SignInScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { SettlementScreen } from '../screens/SettlementScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { RideHistoryScreen } from '../screens/RideHistoryScreen';
import { PriorityScreen } from '../screens/PriorityScreen';
import { ReferralScreen } from '../screens/ReferralScreen';
import { RidePointsScreen } from '../screens/RidePointsScreen';
import { StarPointsScreen } from '../screens/StarPointsScreen';
import { CashScreen } from '../screens/CashScreen';
import { MoneyScreen } from '../screens/MoneyScreen';
import { OnlineChecklistScreen } from '../screens/OnlineChecklistScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { MyDocumentsScreen } from '../screens/MyDocumentsScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { MyBikeScreen } from '../screens/MyBikeScreen';
import { ReportBikeProblemScreen } from '../screens/ReportBikeProblemScreen';
import { HelpScreen } from '../screens/HelpScreen';
import { TrainingScreen } from '../screens/TrainingScreen';
import { RideReportScreen } from '../screens/RideReportScreen';
import { WalletScreen } from '../screens/WalletScreen';
import { DirectRideScreen } from '../screens/DirectRideScreen';
import { ProfileScreen } from '../screens/onboarding/ProfileScreen';
import { DocumentsScreen } from '../screens/onboarding/DocumentsScreen';
import { PendingScreen } from '../screens/onboarding/PendingScreen';
import { RejectedScreen } from '../screens/onboarding/RejectedScreen';
import { defaultImageSource } from '../screens/onboarding/imageSource';
import { useOnboarding } from '../screens/onboarding/useOnboarding';
import { documentUploader } from '../onboarding';
import { ONBOARDING_MAX_DOCUMENT_BYTES } from '../../config';
import { navigationRef } from './ref';
import type { AuthParamList, DriverParamList, DriverOnboardingParamList } from './types';
import { makeStyles } from '../theme';
import { useNavigationTheme } from '../appearance';
import { pushRegistrar } from '../push/firebase';
import { t, useLocale } from '@babana/i18n';

// Réexporté d'ici : posé à l'origine dans ce module, `navigation/__tests__/AppNavigator.test.tsx`
// et d'anciens imports le prennent encore ici. La définition vit dans `./ref` (voir ce fichier).
export { navigationRef };

/**
 * Transitions entre écrans (29 novembre) : celles de la pile native (fil de l'interface, jamais le
 * JavaScript), les mêmes partout -- un écran de détail glisse depuis la droite, la fin de course
 * monte du bas. En-têtes sans ombre, titre appuyé : l'écran se lit comme une page, pas comme une
 * barre d'outils.
 */
const STACK_MOTION = {
  animation: 'slide_from_right',
  animationDuration: 280,
  headerShadowVisible: false,
  headerTitleStyle: { fontWeight: '700' },
} as const;

const AuthStack = createNativeStackNavigator<AuthParamList>();
const DriverStack = createNativeStackNavigator<DriverParamList>();
const OnboardingStack = createNativeStackNavigator<DriverOnboardingParamList>();

/**
 * Racine de navigation de l'app Chauffeur (L6-00) -- même bootstrap de session que
 * apps/client/src/navigation/index.tsx (voir ce fichier pour le détail du raisonnement sur
 * `GET /me`, D35). Ici, ce rafraîchissement compte particulièrement : c'est lui qui donne un
 * `driverStatus` à jour dès l'ouverture de l'app, avant même le premier écran.
 */
function useSession() {
  const [session, setSession] = useState<SessionState<AuthUser>>({ status: 'loading' });

  // 15 novembre : le jeton d'appareil Firebase est enregistré à chaque session établie (restaurée
  // ou nouvelle) -- notifications push, code/docs/firebase.md. Ne bloque jamais l'écran.
  useEffect(() => {
    if (session.status === 'authenticated') pushRegistrar.register().catch(() => undefined);
  }, [session.status]);

  // I18N-EN : la langue du profil reçu du serveur fait foi -- sauf un choix fait ici hors
  // connexion, qui lui est alors renvoyé.
  const serverLanguage = session.status === 'authenticated' ? session.user.language : undefined;
  useEffect(() => {
    if (session.status === 'authenticated') languagePreference.fromServer(serverLanguage).catch(() => undefined);
  }, [session.status, serverLanguage]);

  useEffect(() => {
    bootstrap();
    let cancelled = false;

    (async () => {
      // I18N-EN : la langue gardée sur ce téléphone, avant le premier écran (le splash le couvre).
      await languagePreference.restore();
      const restored = await authClient.restore();
      if (cancelled) return;
      if (!restored) {
        setSession({ status: 'unauthenticated' });
        return;
      }
      try {
        const fresh = await authClient.refreshUser(apiClient);
        if (cancelled) return;
        // 18 décembre : un compte client n'a rien à faire ici (ACCOUNT_IS_CLIENT) -- session
        // ouverte avant que le serveur ne refuse ces connexions. Le rôle vient de `GET /me`,
        // jamais de la session restaurée (hors ligne, son utilisateur est vide).
        if (fresh.user.role === 'client') {
          await dismissClientAccount();
          return;
        }
        setSession({ status: 'authenticated', user: fresh.user });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError) {
          // Jeton de renouvellement révoqué/expiré -- le renouvellement transparent (apiClient)
          // a déjà déclenché handleRefreshFailure() (session.ts), qui efface le trousseau et
          // appelle onSessionLost() -- l'abonnement ci-dessous fera passer session à
          // 'unauthenticated'.
          return;
        }
        // Hors ligne : on continue avec le statut restauré (potentiellement périmé) plutôt que
        // de bloquer le démarrage -- voir le garde-fou de renderSignedIn ci-dessous : par
        // défaut-refus, un statut inconnu ou périmé route vers Pending, jamais vers les écrans
        // de course (le serveur reste l'arbitre final, invariant 3 -- DRIVER_NOT_APPROVED existe
        // précisément pour ce cas).
        setSession({ status: 'authenticated', user: restored.user });
      }
    })();

    const unsubscribe = onSessionLost(() => {
      if (!cancelled) setSession({ status: 'unauthenticated' });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  function handleSignedIn(authState: AuthState) {
    setSession({ status: 'authenticated', user: authState.user });
  }

  return { session, handleSignedIn };
}

/** Sous le splash animé (BrandSplash, posé par App) : un simple fond, le splash couvre l'attente. */
function LoadingScreen() {
  const styles = useStyles();
  return <View testID="session-loading" style={styles.signedInRoot} />;
}

function SignInStack({ onSignedIn }: { onSignedIn: (session: AuthState) => void }) {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false, animation: 'fade' }}>
      <AuthStack.Screen name="SignIn">{() => <SignInScreen onSignedIn={onSignedIn} />}</AuthStack.Screen>
    </AuthStack.Navigator>
  );
}

/**
 * Parcours d'inscription et de suivi de dossier (L6-15) : profil -> dépôt des pièces -> écran
 * d'attente, plus l'écran de dossier refusé (amoa/questions/REPONSES-2026-09-04.md §2). L'écran
 * d'entrée est calculé à l'ouverture depuis l'état serveur (`useOnboarding`, qui prend
 * `driverStatus` en compte) -- rouvrir l'app après une fermeture retombe sur la bonne étape
 * (critère 1). Les écrans ne lisent jamais le serveur eux-mêmes : ils reçoivent `slots`, le
 * motif de refus et les gestes en props.
 */
function OnboardingNavigator({ user }: { user: AuthUser }) {
  const onboarding = useOnboarding(user.id, user.driverStatus);
  // Sûr par construction : `Rejected` n'est l'écran d'entrée que quand `driverStatus` vaut
  // 'rejected' ou 'suspended' (resolveOnboardingRoute) -- le repli 'rejected' ne sert qu'à
  // satisfaire le typage.
  const rejectedStatus: 'rejected' | 'suspended' = user.driverStatus === 'suspended' ? 'suspended' : 'rejected';

  if (onboarding.status === 'loading') {
    return <PlaceholderScreen title={APP_NAME} task="chargement du dossier" />;
  }

  return (
    <OnboardingStack.Navigator initialRouteName={onboarding.initialRoute} screenOptions={{ headerShown: false, ...STACK_MOTION }}>
      <OnboardingStack.Screen name="Profile">
        {({ navigation }) => (
          <ProfileScreen
            user={{ displayName: user.displayName, photoUrl: user.photoUrl }}
            onContinue={async () => {
              await onboarding.acknowledgeProfile();
              navigation.replace('Documents');
            }}
          />
        )}
      </OnboardingStack.Screen>
      <OnboardingStack.Screen name="Documents">
        {({ navigation, route }) => (
          <DocumentsScreen
            slots={onboarding.slots}
            pendingUploads={onboarding.pendingUploads}
            imageSource={defaultImageSource}
            uploader={documentUploader}
            maxBytes={ONBOARDING_MAX_DOCUMENT_BYTES}
            focusType={route.params?.focusType}
            onSavePending={onboarding.savePending}
            onClearPending={onboarding.clearPending}
            onRefresh={onboarding.refresh}
            onAllSubmitted={() => navigation.replace('Pending')}
          />
        )}
      </OnboardingStack.Screen>
      <OnboardingStack.Screen name="Pending">
        {({ navigation }) => (
          <PendingScreen
            slots={onboarding.slots}
            onFix={(type) => navigation.navigate('Documents', { focusType: type })}
            onRefresh={onboarding.refresh}
          />
        )}
      </OnboardingStack.Screen>
      <OnboardingStack.Screen name="Rejected">
        {({ navigation }) => (
          <RejectedScreen
            status={rejectedStatus}
            reason={user.driverRejectionReason ?? null}
            onResubmit={() => navigation.navigate('Documents')}
          />
        )}
      </OnboardingStack.Screen>
    </OnboardingStack.Navigator>
  );
}

function DriverNavigator() {
  // I18N-EN : redessiné au changement de langue, les titres des barres suivent.
  useLocale();
  return (
    <DriverStack.Navigator initialRouteName="Home" screenOptions={STACK_MOTION}>
      <DriverStack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
      <DriverStack.Screen
        name="Settlement"
        component={SettlementScreen}
        options={{ headerShown: false, gestureEnabled: false, animation: 'fade_from_bottom' }}
      />
      <DriverStack.Screen name="Cash" component={CashScreen} options={{ title: t('Ma caisse') }} />
      <DriverStack.Screen name="Account" component={AccountScreen} options={{ title: t('Mon profil') }} />
      <DriverStack.Screen name="RideHistory" component={RideHistoryScreen} options={{ title: t('Mes courses') }} />
      <DriverStack.Screen name="Priority" component={PriorityScreen} options={{ title: t('Ma priorité') }} />
      <DriverStack.Screen name="Referral" component={ReferralScreen} options={{ title: t('Parrainer un client') }} />
      <DriverStack.Screen name="RidePoints" component={RidePointsScreen} options={{ title: t('Courses acceptées') }} />
      <DriverStack.Screen name="StarPoints" component={StarPointsScreen} options={{ title: t('Note des clients') }} />
      <DriverStack.Screen name="DirectRide" component={DirectRideScreen} options={{ title: t('Course directe') }} />
      <DriverStack.Screen name="Money" component={MoneyScreen} options={{ title: t('Argent') }} />
      <DriverStack.Screen name="Wallet" component={WalletScreen} options={{ title: '' }} />
      <DriverStack.Screen name="OnlineChecklist" component={OnlineChecklistScreen} options={{ title: t('Résolution de problèmes') }} />
      <DriverStack.Screen name="MyDocuments" component={MyDocumentsScreen} options={{ title: t('Mes documents') }} />
      <DriverStack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: t('Supprimer mon compte') }} />
      <DriverStack.Screen name="MyBike" component={MyBikeScreen} options={{ title: t('Ma moto') }} />
      <DriverStack.Screen name="ReportBikeProblem" component={ReportBikeProblemScreen} options={{ title: t('Signaler un problème') }} />
      <DriverStack.Screen name="Help" component={HelpScreen} options={{ title: t('Aide') }} />
      <DriverStack.Screen name="Training" component={TrainingScreen} options={{ title: t('Se former') }} />
      <DriverStack.Screen name="RideReport" component={RideReportScreen} options={{ title: t('Signaler un problème') }} />
      <DriverStack.Screen name="Settings" component={SettingsScreen} options={{ title: t('Paramètres') }} />
    </DriverStack.Navigator>
  );
}

/**
 * Un chauffeur `approved` accède aux écrans de course ; tout le reste -- `pending` (spécification
 * L6-00), `rejected`, `suspended`, ou un statut absent parce que le rafraîchissement de session a
 * échoué hors ligne -- est routé vers le parcours d'inscription / suivi de dossier (L6-15).
 * Défaut-refus délibéré : seul `approved` est nommé explicitement, jamais l'inverse.
 */
function DriverAppSwitch({ user }: { user: AuthUser }) {
  if (user.driverStatus === 'approved') return <DriverNavigator />;
  return <OnboardingNavigator user={user} />;
}

export function AppNavigator({ onSessionResolved }: { onSessionResolved?: () => void } = {}) {
  const styles = useStyles();
  const { session, handleSignedIn } = useSession();
  const navigationTheme = useNavigationTheme();
  const resolved = session.status !== 'loading';

  // Le splash animé (App) s'efface quand la session est connue -- connecté ou non.
  useEffect(() => {
    if (resolved) onSessionResolved?.();
  }, [resolved, onSessionResolved]);

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme}>
      <AuthGate<AuthUser>
        session={session}
        renderLoading={() => <LoadingScreen />}
        renderSignedOut={() => <SignInStack onSignedIn={handleSignedIn} />}
        renderSignedIn={(user) => (
          <View style={styles.signedInRoot}>
            {/* Permanent (L6-16, critère 1) : monté une fois pour toute la session authentifiée,
                y compris pendant l'inscription/le suivi de dossier -- un chauffeur qui change
                d'écran ne doit jamais perdre de vue son état de connexion. */}
            <ConnectionBanner />
            {user.driverStatus === 'approved' ? <RideChatNotice /> : null}
            <DriverAppSwitch user={user} />
          </View>
        )}
      />
    </NavigationContainer>
  );
}

const useStyles = makeStyles((_c) => ({
  signedInRoot: {
    flex: 1,
  },
}));
