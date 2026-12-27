import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, NativeModules, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { loadRelatives, storeRelatives } from '../relativeStore';
import { t, useLocale } from '@babana/i18n';
import { Appear, Button, TextField, makeStyles, useTheme } from '@babana/ui';
import { authClient } from '../auth';
import type { Passenger } from '../navigation/types';
import { normalizePassenger, saveRelative } from '../passengers';

/**
 * « Qui va voyager ? » (THIRD-PARTY, 27 décembre, sur le modèle de la vidéo Yango) : un panneau qui
 * monte du bas sur l'écran de commande assombri, jamais un nouvel écran. Le fond passe par le
 * fondu natif du `Modal`, le panneau par `Appear kind="sheet"` : ni l'un ni l'autre ne part d'un
 * état caché (`motion.ts`, WHITE-SCREEN).
 *
 * Le nom reste un champ visible et obligatoire à côté du numéro (maître d'ouvrage, 27 décembre).
 * Le choix ne touche ni le départ ni l'estimation : il revient tel quel à l'écran de commande.
 */

interface Props {
  visible: boolean;
  value: Passenger | undefined;
  onClose: () => void;
  onChange: (person: Passenger) => void;
}

export function PassengerSheet({ visible, value, onClose, onChange }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+237');
  const [editing, setEditing] = useState<string>();
  const [list, setList] = useState<Passenger[]>([]);
  const [service, setService] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const normalized = normalizePassenger(name, phone);
  const saved = list.find((person) => person.phone === normalized?.phone);

  function fill(person?: Passenger, edit = false) {
    setName(person?.name ?? '');
    setPhone(person?.phone ?? '+237');
    setEditing(edit ? person?.phone : undefined);
    setError('');
  }

  // Chaque ouverture repart du passager en cours et relit les proches du compte.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    fill(value);
    setList([]);
    setService('');
    const id = authClient.getUser()?.id;
    if (!id) return;
    const key = 'babana.passengers.' + id;
    loadRelatives(key).then(
      (relatives) => {
        if (cancelled || !relatives) return;
        setList(relatives);
        setService(key);
      },
      () => {
        if (!cancelled) setError(t('Proches indisponibles. Utilisez la saisie manuelle.'));
      }
    );
    return () => {
      cancelled = true;
    };
    // Seulement à l'ouverture : le passager choisi ensuite ne doit pas réécrire la saisie en cours.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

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

  function toggleSaved(enabled: boolean) {
    if (enabled) return submit(true);
    if (!saved) return;
    Alert.alert(t('Supprimer « {name} » ?', { name: saved.name }), undefined, [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Supprimer'), style: 'destructive', onPress: () => persist(list.filter((p) => p.phone !== saved.phone)) },
    ]);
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
    onChange(person);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* En edge-to-edge, la fenêtre ne rétrécit plus sous le clavier : le panneau remonte seul. */}
      <KeyboardAvoidingView style={styles.keyboard} behavior="padding">
        <View style={styles.backdrop}>
          <Pressable
            testID="passenger-backdrop"
            accessibilityRole="button"
            accessibilityLabel={t('Fermer')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <Appear kind="sheet" style={styles.panel}>
            <SafeAreaView edges={['bottom']} style={styles.sheetArea}>
              <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled" testID="passenger-sheet">
                <View style={styles.grabber} />
                <View style={styles.header}>
                  <Pressable testID="passenger-close" accessibilityRole="button" accessibilityLabel={t('Fermer')} onPress={onClose} hitSlop={10} style={styles.back}>
                    <Text style={styles.backText}>←</Text>
                  </Pressable>
                  <Text style={styles.title}>{t('Qui va voyager ?')}</Text>
                </View>
                <Text style={styles.hint}>{t('Vérifiez que le passager est joignable. Seul le chauffeur affecté recevra ses coordonnées.')}</Text>
                {NativeModules?.PassengerContacts ? (
                  <Pressable testID="passenger-contact" accessibilityRole="button" onPress={pick} style={({ pressed }) => [styles.contacts, pressed ? styles.pressed : null]}>
                    <Text style={styles.contactsText}>{t('Contacts')}</Text>
                  </Pressable>
                ) : null}
                <TextField testID="passenger-name" style={styles.input} placeholder={t('Nom du passager')} maxLength={60} value={name} onChangeText={setName} />
                <TextField testID="passenger-phone" style={styles.input} placeholder="+237" accessibilityLabel={t('Téléphone du passager')} keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                {service ? editing ? (
                  <Text style={styles.link} accessibilityRole="button" disabled={busy} onPress={() => submit(true)}>
                    {t('Enregistrer les modifications')}
                  </Text>
                ) : (
                  <View style={styles.saveRow}>
                    <Text style={styles.saveLabel}>{t('Enregistrer ce passager')}</Text>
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
                <Button testID="passenger-next" label={t('Valider')} onPress={() => submit(false)} />
                {list.length ? <Text style={styles.section}>{t('Proches enregistrés')}</Text> : null}
                {list.map((person, index) => (
                  <View key={person.phone} style={styles.relative}>
                    <Pressable
                      testID={`passenger-relative-${index}`}
                      accessibilityRole="button"
                      onPress={() => onChange(person)}
                      style={({ pressed }) => [styles.relativeMain, pressed ? styles.pressed : null]}
                    >
                      <Text style={styles.relativeName}>{person.name}</Text>
                      <Text style={styles.relativePhone}>{person.phone}</Text>
                    </Pressable>
                    <Text style={styles.link} accessibilityRole="button" onPress={() => fill(person, true)}>{t('Modifier')}</Text>
                    <Text style={[styles.link, { color: colors.dangerText }]} accessibilityRole="button" disabled={busy} onPress={() => persist(list.filter((p) => p.phone !== person.phone))}>
                      {t('Supprimer')}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </SafeAreaView>
          </Appear>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  keyboard: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  panel: { maxHeight: '88%' },
  sheetArea: { backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheet: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, gap: 12 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { paddingVertical: 4, paddingRight: 4 },
  backText: { color: c.ink, fontSize: 24 },
  title: { flex: 1, color: c.ink, fontSize: 22, fontWeight: '700' },
  hint: { color: c.inkSoft },
  contacts: {
    alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999,
    backgroundColor: c.brand,
  },
  contactsText: { color: c.onBrand, fontWeight: '700' },
  input: { borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 12, fontSize: 16 },
  error: { color: c.dangerText },
  saveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52 },
  saveLabel: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: c.ink },
  section: {
    marginTop: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8,
    backgroundColor: c.canvas, color: c.muted, fontWeight: '600',
  },
  relative: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: c.border },
  relativeMain: { flex: 1, paddingVertical: 10 },
  relativeName: { color: c.ink, fontSize: 16, fontWeight: '600' },
  relativePhone: { color: c.muted },
  link: { color: c.brandText, paddingVertical: 12, fontWeight: '700' },
  pressed: { opacity: 0.75 },
}));
