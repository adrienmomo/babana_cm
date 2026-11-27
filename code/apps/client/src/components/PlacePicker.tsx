import React from 'react';
import { searchPlace } from '@babana/maps';
import { PlaceSearchField } from '@babana/ui';
import type { RidePoint } from '../navigation/types';

/**
 * Recherche de lieu par texte (L6-06) : le champ partagé (`@babana/ui`, PlaceSearchField), branché
 * sur la recherche de `@babana/maps`. HomeScreen reste la seule source de vérité pour « quel point
 * est actif » -- ce champ ne connaît que `onSelect`.
 */
export interface PlacePickerProps {
  placeholder: string;
  onSelect: (point: RidePoint) => void;
  /** Injectable pour les tests -- une vraie temporisation par défaut. */
  wait?: (ms: number) => Promise<void>;
}

export function PlacePicker({ placeholder, onSelect, wait }: PlacePickerProps) {
  return <PlaceSearchField placeholder={placeholder} search={searchPlace} onSelect={onSelect} wait={wait} />;
}
