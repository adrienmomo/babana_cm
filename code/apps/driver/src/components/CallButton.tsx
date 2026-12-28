import React from 'react';
import { Linking, Pressable, Text } from 'react-native';
import { useButtonLabels, useButtons } from '../theme';
import { t, useLocale } from '@babana/i18n';

/**
 * Bouton d'appel du client (D42, L6-13) : « coordonnées du client accessibles pour l'appeler
 * pendant la course » (spécification, referme `amoa/questions/L6-13.md`). Symétrique de
 * `apps/client/src/components/CallButton.tsx`.
 *
 * **Absent, jamais inerte** (même discipline que `EmergencyButton`) : `clientPhoneNumber` est
 * `null` tant que l'enregistrement de proposition n'a pas pu être lu (D30) -- ce composant ne
 * rend rien plutôt qu'un bouton qui échouerait silencieusement à composer un numéro absent.
 */
export interface CallButtonProps {
  passenger?: boolean;
  booker?: boolean;
  clientPhoneNumber: string | null;
}

export function CallButton({ clientPhoneNumber, passenger, booker }: CallButtonProps) {
  useLocale();
  const buttonLabels = useButtonLabels();
  const buttons = useButtons();
  if (!clientPhoneNumber) return null;
  const label = booker ? t('Appeler le commanditaire') : passenger ? t('Appeler le passager') : t('Appeler le client');

  return (
    <Pressable
      testID={booker ? 'call-booker-button' : 'call-client-button'}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        Linking.openURL(`tel:${clientPhoneNumber}`).catch(() => {
          // Aucun composeur disponible -- rien de plus à faire ici (même filet que côté Client).
        });
      }}
      style={({ pressed }) => [buttons.base, buttons.md, buttons.secondary, buttons.floating, pressed ? buttons.pressed : null]}
    >
      <Text style={[buttonLabels.base, buttonLabels.brand]}>{label}</Text>
    </Pressable>
  );
}
