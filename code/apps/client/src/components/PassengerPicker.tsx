import React, { useState } from 'react';
import { Alert, Modal, NativeModules, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { loadRelatives, storeRelatives } from '../relativeStore';
import { t, useLocale } from '@babana/i18n';
import { Button, useTheme } from '@babana/ui';
import { authClient } from '../auth';
import type { Passenger } from '../navigation/types';
import { normalizePassenger, saveRelative } from '../passengers';

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
  choices: { flexDirection: 'row', gap: 8, marginVertical: 6 },
  choice: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    minHeight: 48, paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderRadius: 16,
  },
  choiceLabel: { flexShrink: 1, fontWeight: '700', textAlign: 'center' },
  glyph: { width: 22, height: 20, justifyContent: 'center' },
  head: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, marginLeft: 3 },
  shoulders: { width: 15, height: 8, marginTop: 2, borderWidth: 2, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomWidth: 0 },
  plus: { position: 'absolute', right: 0, top: -2, fontSize: 15, lineHeight: 16, fontWeight: '800' },
  saveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52 },
  saveLabel: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  sheet: { paddingHorizontal: 22, paddingVertical: 48, gap: 12 },
  title: { fontSize: 22, fontWeight: '700' },
});

interface Props {
  value: Passenger | undefined;
  disabled: boolean;
  onChange: (person?: Passenger) => void;
}

export function PassengerPicker({ value, disabled, onChange }: Props) {
  useLocale();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+237');
  const [editing, setEditing] = useState<string>();
  const [list, setList] = useState<Passenger[]>([]);
  const [service, setService] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = { color: colors.ink, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 12 };
  const link = { color: colors.brandText, paddingVertical: 12, fontWeight: '700' as const };

  const normalized = normalizePassenger(name, phone);
  const saved = list.find((person) => person.phone === normalized?.phone);

  function toggleSaved(enabled: boolean) {
    if (enabled) return submit(true);
    if (!saved) return;
    Alert.alert(t('Supprimer « {name} » ?', { name: saved.name }), undefined, [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Supprimer'), style: 'destructive', onPress: () => persist(list.filter((p) => p.phone !== saved.phone)) },
    ]);
  }

  function fill(person?: Passenger, edit = false) {
    setName(person?.name ?? '');
    setPhone(person?.phone ?? '+237');
    setEditing(edit ? person?.phone : undefined);
    setError('');
  }

  async function show() {
    fill(value);
    setOpen(true);
    setList([]);
    setService('');
    const id = authClient.getUser()?.id;
    if (!id) return;
    const key = 'babana.passengers.' + id;
    try {
      const relatives = await loadRelatives(key);
      if (!relatives) return;
      setList(relatives);
      setService(key);
    } catch {
      setError(t('Proches indisponibles. Utilisez la saisie manuelle.'));
    }
  }

  async function persist(next: Passenger[]) {
    if (!service || busy) return;
    setBusy(true);
    try {
      await storeRelatives(service, next);
      setList(next);
      setEditing(undefined);
      setError('');
    } catch {
      setError(t('Enregistrement impossible. Réessayez.'));
    } finally {
      setBusy(false);
    }
  }

  async function pick() {
    try {
      const contact = await NativeModules.PassengerContacts.pick();
      if (contact) fill(contact);
    } catch {
      setError(t('Contact indisponible. Saisissez le numéro manuellement.'));
    }
  }

  function submit(save: boolean) {
    const person = normalizePassenger(name, phone);
    if (!person) {
      setError(t('Indiquez un nom et un numéro camerounais valide de 9 chiffres.'));
      return;
    }
    if (save) {
      const next = saveRelative(list, person, editing);
      if (!next) setError(t('Ce numéro est déjà enregistré.'));
      else persist(next);
      return;
    }
    setOpen(false);
    onChange(person);
  }

  return (
    <View>
      <View style={styles.choices}>
        {[false, true].map((other) => {
          const selected = other === !!value;
          const color = selected ? colors.onBrand : colors.inkSoft;
          const label = other ? t('Pour quelqu’un d’autre') : t('Pour moi');
          return (
            <Pressable
              key={String(other)}
              testID={other ? 'passenger-other' : 'passenger-self'}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              disabled={disabled || (!other && !value)}
              onPress={other ? show : () => onChange()}
              style={({ pressed }) => [styles.choice, {
                flex: other ? 1.65 : 1,
                backgroundColor: selected ? (pressed ? colors.brandPressed : colors.brand) : (pressed ? colors.brandSoft : colors.surface),
                borderColor: selected ? colors.brand : colors.borderStrong,
              }]}
            >
              <View style={styles.glyph} accessible={false}>
                <View style={[styles.head, { borderColor: color }]} />
                <View style={[styles.shoulders, { borderColor: color }]} />
                {other ? <Text allowFontScaling={false} style={[styles.plus, { color }]}>+</Text> : null}
              </View>
              <Text style={[styles.choiceLabel, { color }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {value ? <Text style={input}>{value.name} · {value.phone}</Text> : null}
      {open ? (
        <Modal visible animationType="slide" onRequestClose={() => setOpen(false)}>
          <ScrollView style={{ backgroundColor: colors.canvas }} contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
            <Text style={[styles.title, { color: colors.ink }]}>{t('Pour quelqu’un d’autre')}</Text>
            <Text style={{ color: colors.inkSoft }}>{t('Vérifiez que le passager est joignable. Seul le chauffeur affecté recevra ses coordonnées.')}</Text>
            {NativeModules?.PassengerContacts ? <Text testID="passenger-contact" accessibilityRole="button" style={link} onPress={pick}>{t('Choisir dans les contacts')}</Text> : null}
            <TextInput testID="passenger-name" style={input} placeholderTextColor={colors.muted} placeholder={t('Nom du passager')} maxLength={60} value={name} onChangeText={setName} />
            <TextInput testID="passenger-phone" style={input} placeholderTextColor={colors.muted} placeholder="+237" accessibilityLabel={t('Téléphone du passager')} keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
            {error ? <Text accessibilityRole="alert" style={{ color: colors.dangerText }}>{error}</Text> : null}
            {service ? editing ? (
              <Text style={link} accessibilityRole="button" disabled={busy} onPress={() => submit(true)}>
                {t('Enregistrer les modifications')}
              </Text>
            ) : (
              <View style={styles.saveRow}>
                <Text style={[styles.saveLabel, { color: colors.ink }]}>{t('Enregistrer ce passager')}</Text>
                <Switch
                  testID="passenger-save"
                  accessibilityLabel={t('Enregistrer ce passager')}
                  value={!!saved}
                  disabled={busy}
                  onValueChange={toggleSaved}
                  trackColor={{ false: '#9CA3AF', true: '#2563EB' }}
                  ios_backgroundColor="#9CA3AF"
                  thumbColor="#FFFFFF"
                />
              </View>
            ) : null}
            <Button testID="passenger-next" label={t('Choisir le départ du passager')} onPress={() => submit(false)} />
            <Text style={link} accessibilityRole="button" onPress={() => setOpen(false)}>{t('Annuler')}</Text>
            {list.map((person) => (
              <View key={person.phone} style={input}>
                <Text style={link} accessibilityRole="button" onPress={() => fill(person)}>{person.name} · {person.phone}</Text>
                <View style={styles.row}>
                  <Text style={link} accessibilityRole="button" onPress={() => fill(person, true)}>{t('Modifier')}</Text>
                  <Text style={link} accessibilityRole="button" disabled={busy} onPress={() => persist(list.filter((p) => p.phone !== person.phone))}>{t('Supprimer')}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </Modal>
      ) : null}
    </View>
  );
}
