import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, NativeModules, PanResponder, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { loadRelatives, storeRelatives } from '../relativeStore';
import { t, useLocale } from '@babana/i18n';
import { Appear, Button, TextField, makeStyles, useTheme, usePlaceSearch, PLACE_SEARCH_MIN_QUERY_LENGTH } from '@babana/ui';
import { authClient } from '../auth';
import type { Passenger, RidePoint } from '../navigation/types';
import { passengerDraft, saveRelative, type SavedPassenger } from '../passengers';
import { SPRING } from '../motion';
import { sheetDragIntent } from '../sheetDrag';

import { searchPlace } from '@babana/maps';

interface Props {
  visible: boolean;
  value?: Passenger;
  origin?: RidePoint;
  onClose: () => void;
  onChange: (person?: Passenger, pickup?: RidePoint) => void;
}

type Panel = 'menu' | 'directory' | 'manual' | 'address' | 'pickup';

/** Une silhouette et un « + » : commander pour quelqu'un d'autre. */
function PersonPlusGlyph({ color }: { color: string }) {
  const styles = useStyles();
  return (
    <View style={styles.glyph} accessible={false}>
      <View style={[styles.glyphHead, { borderColor: color }]} />
      <View style={[styles.glyphShoulders, { borderColor: color }]} />
      <Text allowFontScaling={false} style={[styles.glyphPlus, { color }]}>+</Text>
    </View>
  );
}

export function PassengerSelector({ value, origin, onChange }: Pick<Props, 'value' | 'origin' | 'onChange'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const name = value?.name.trim();
  const person = value ? (name && !/^[+\d\s().-]+$/.test(name) ? name : t('Passager')) : t('Moi-même');
  return (
    <>
      <Pressable
        testID="passenger-other"
        accessibilityRole="button"
        accessibilityLabel={t('Commander pour : {person}', { person })}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.selector, pressed && styles.pressed]}
      >
        <PersonPlusGlyph color={colors.ink} />
        <View style={styles.beneficiary}>
          <Text style={styles.prefix}>{t('Commander pour :')}</Text>
          <Text numberOfLines={1} style={styles.person}>{person}</Text>
        </View>
        <View style={styles.chevron} />
      </Pressable>
      {open ? <PassengerSheet visible value={value} origin={origin} onClose={() => setOpen(false)}
        onChange={(next, point) => { setOpen(false); onChange(next, point); }} /> : null}
    </>
  );
}

export function PassengerSheet({ visible, value, origin, onClose, onChange }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+237');
  const [editing, setEditing] = useState<string>();
  const [list, setList] = useState<SavedPassenger[]>([]);
  const [service, setService] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Tiré vers le bas, le panneau suit le doigt -- par sa tête, hors de la zone qui défile : sur
  // Android, un ScrollView natif prend le geste vertical avant le JavaScript. Relâché assez bas
  // (ou d'un coup), il se ferme ; sinon il remonte. Jamais au-dessus de sa place.
  const pull = useSharedValue(0);
  const closeNow = useRef(onClose);
  closeNow.current = onClose;
  const pullStyle = useAnimatedStyle(() => ({ transform: [{ translateY: pull.value }] }));
  const drag = useMemo(
    () =>
      PanResponder.create({
        // Pris dès le toucher, comme la poignée de la commande ; la flèche, plus profonde, garde son appui.
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => cancelAnimation(pull),
        onPanResponderMove: (_e, g) => {
          pull.value = Math.max(0, g.dy);
        },
        onPanResponderRelease: (_e, g) => {
          if (sheetDragIntent(g.dx, g.dy, g.vy) === 'down') closeNow.current();
          else pull.value = withSpring(0, SPRING);
        },
        onPanResponderTerminate: () => {
          pull.value = withSpring(0, SPRING);
        },
      }),
    [pull]
  );

  const [panel, setPanel] = useState<Panel>('menu');
  const [save, setSave] = useState(false);
  const [label, setLabel] = useState('');
  const [pickup, setPickup] = useState<RidePoint>();
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState('');
  const [pending, setPending] = useState<SavedPassenger>();
  const places = usePlaceSearch(panel === 'address' ? place : '', searchPlace);
  const generation = useRef(0);

  function form(person?: Passenger) {
    setName(person?.name ?? '');
    setPhone(person?.phone ?? '+237');
    setError('');
  }

  function edit(person?: SavedPassenger) {
    form(person);
    setEditing(person?.phone);
    setLabel(person?.label ?? '');
    setPickup(person ? person.pickup : origin);
    setPlace('');
    setPanel('address');
  }

  useEffect(() => {
    if (!visible) return;
    const current = ++generation.current;
    pull.value = 0;
    setPanel('menu');
    setPlace('');
    setName('');
    setPhone('+237');
    setEditing(undefined);
    setPending(undefined);
    setSave(false);
    setBusy(false);
    setError('');
    setList([]);
    setQuery('');
    setService('');
    const id = authClient.getUser()?.id;
    const invalidate = () => { generation.current = current + 1; };
    if (!id) return invalidate;
    const key = 'babana.passengers.' + id;
    loadRelatives(key).then((entries) => {
      if (entries && generation.current === current && authClient.getUser()?.id === id) {
        setList(entries);
        setService(key);
      }
    }).catch(() => {
      if (generation.current === current) setService('');
    });
    return invalidate;
  }, [visible, pull]);

  function authorized() {
    const id = authClient.getUser()?.id;
    return !!id && service === 'babana.passengers.' + id;
  }

  async function persist(next: SavedPassenger[]) {
    if (!visible || !authorized() || busy) return false;
    const current = generation.current;
    setBusy(true);
    try {
      await storeRelatives(service, next);
      if (current !== generation.current || !authorized()) return false;
      setList(next);
      setError('');
      return true;
    } catch {
      setError(t('Enregistrement impossible. Réessayez.'));
      return false;
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }

  async function pick(direct: boolean) {
    const current = generation.current;
    setError('');
    try {
      const contact = await NativeModules.PassengerContacts?.pick();
      if (current !== generation.current) return;
      if (contact) {
        const person = passengerDraft(contact.name ?? '', contact.phone ?? '');
        if (direct) { setLabel(''); setSave(false); }
        form(contact);
        if (!person) setError(t('Vérifiez le nom et le numéro camerounais de 9 chiffres.'));
      } else if (direct) {
        form();
        setError(t('Sélection indisponible ou annulée. Saisissez le numéro.'));
      }
    } catch {
      if (current !== generation.current) return;
      if (direct) form();
      setError(t('Contact indisponible. Saisissez le numéro manuellement.'));
    }
    if (direct) setPanel('manual');
  }

  function select(entry: SavedPassenger, replace = false) {
    if (!authorized()) return;
    const point = entry.pickup;
    const passenger = { name: entry.name, phone: entry.phone };
    if (point && !origin) return onChange(passenger, point);
    if (point && origin && (point.position.latitude !== origin.position.latitude || point.position.longitude !== origin.position.longitude)) {
      if (replace) return onChange(passenger, point);
      setPending(entry);
      setPanel('pickup');
      return;
    }
    onChange(passenger);
  }

  async function submit() {
    const person = passengerDraft(name, phone);
    if (!person) return setError(t('Vérifiez le nom et le numéro camerounais de 9 chiffres.'));
    if (panel === 'address' || save) {
      if (panel === 'address' && place.trim()) return setError(t('Sélectionnez un point de départ.'));
      const entry = panel === 'address'
        ? { ...person, label: label.trim(), ...(pickup ? { pickup } : {}) }
        : person;
      const next = saveRelative(list, entry, panel === 'address' ? editing : undefined);
      if (!next) return setError(t('Ce numéro est déjà enregistré.'));
      if (!(await persist(next))) return;
      if (panel === 'address') {
        setQuery('');
        setPanel('directory');
        return;
      }
    }
    onChange(person);
  }

  const title = panel === 'menu' ? t('Commander pour') : panel === 'manual' ? t('Ajouter un passager')
    : panel === 'address' ? (editing ? t('Modifier une adresse') : t('Ajouter une adresse'))
    : panel === 'pickup' ? t('Quel départ utiliser ?') : t('Adresses enregistrées');
  const available = list.filter((item) => [item.name, item.phone, item.label, item.pickup?.label]
    .some((part) => part?.toLowerCase().replace(/\s/g, '').includes(query.toLowerCase().replace(/\s/g, ''))));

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
            <Animated.View style={pullStyle}>
            <SafeAreaView edges={['bottom']} style={styles.sheetArea}>
              <View {...drag.panHandlers} testID="passenger-sheet-handle" style={styles.dragZone}>
              <View style={styles.grabber} />
              <View style={styles.header}>
                <Pressable testID="passenger-close" accessibilityRole="button" accessibilityLabel={t('Fermer')} onPress={onClose} hitSlop={10} style={styles.back}>
                  <Text style={styles.backText}>←</Text>
                </Pressable>
                <Text style={styles.title}>{title}</Text>
              </View>
              </View>
              <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled" testID="passenger-sheet">
                {panel === 'menu' ? (
                  <>
                    {value ? <Button testID="passenger-self" variant="secondary" label={t('Moi-même')} onPress={() => onChange()} /> : null}
                    <Button testID="passenger-directory" variant="secondary" label={t('Adresses enregistrées')} onPress={() => setPanel('directory')} />
                    <Button testID="passenger-contacts" variant="secondary" label={t('Contacts du téléphone')} onPress={() => pick(true)} />
                    <Button testID="passenger-manual" label={t('Quelqu’un d’autre')} onPress={() => { form(value); setLabel(''); setSave(false); setPanel('manual'); }} />
                  </>
                ) : panel === 'directory' ? (
                  !authorized() ? <Text style={styles.hint}>{t('Proches indisponibles. Utilisez la saisie manuelle.')}</Text> : <>
                    <TextField testID="directory-search" style={styles.input} placeholder={t('Rechercher une adresse')} value={query} onChangeText={setQuery} />
                    <Button testID="directory-add" label={t('Ajouter une adresse')} onPress={() => edit()} disabled={busy} />
                    {!available.length ? <Text style={styles.hint}>{t('Aucune adresse trouvée')}</Text> : null}
                    {available.map((entry, index) => (
                      <View key={entry.phone} style={styles.relative}>
                        <Pressable testID={`passenger-relative-${index}`} disabled={busy} accessibilityRole="button" onPress={() => select(entry)} style={styles.relativeMain}>
                          <Text style={styles.relativeName}>{entry.label || entry.name || entry.phone}</Text>
                          <Text style={styles.relativePhone}>{[entry.label && entry.name, entry.phone, entry.pickup?.label].filter(Boolean).join(' · ')}</Text>
                        </Pressable>
                        <Text testID={`edit-${index}`} style={styles.link} accessibilityRole="button" disabled={busy} onPress={() => edit(entry)}>{t('Modifier')}</Text>
                        <Text testID={`delete-${index}`} style={[styles.link, { color: colors.dangerText }]} accessibilityRole="button" disabled={busy}
                          onPress={() => Alert.alert(t('Supprimer « {name} » ?', { name: entry.label || entry.name || entry.phone }), undefined, [
                            { text: t('Annuler'), style: 'cancel' },
                            { text: t('Supprimer'), style: 'destructive', onPress: () => persist(list.filter((p) => p.phone !== entry.phone)) },
                          ])}>{t('Supprimer')}</Text>
                      </View>
                    ))}
                  </>
                ) : panel === 'pickup' && pending?.pickup ? (
                  <>
                    <Text style={styles.hint}>{origin?.label}</Text>
                    <Button testID="keep-pickup" variant="secondary" label={t('Garder mon départ')} onPress={() => onChange({ name: pending.name, phone: pending.phone })} />
                    <Text style={styles.hint}>{pending.pickup.label}</Text>
                    <Button testID="use-pickup" label={t('Utiliser cette adresse')} onPress={() => select(pending, true)} />
                  </>
                ) : (
                  <>
                    {NativeModules?.PassengerContacts ? (
                      <Pressable testID="passenger-contact" accessibilityRole="button" onPress={() => pick(false)} style={styles.contacts}>
                        <Text style={styles.contactsText}>{t('Choisir depuis mes contacts')}</Text>
                      </Pressable>
                    ) : null}
                    <TextField testID="passenger-phone" style={styles.input} placeholder="+237" accessibilityLabel={t('Téléphone du passager')} keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
                    <TextField testID="passenger-name" style={styles.input} placeholder={t('Nom du passager (facultatif)')} maxLength={60} value={name} onChangeText={setName} />
                    {panel === 'manual' ? (
                      <View style={styles.saveRow}>
                        <Text style={styles.saveLabel}>{t('Enregistrer dans mon répertoire')}</Text>
                        <Switch testID="passenger-save" accessibilityLabel={t('Enregistrer dans mon répertoire')} disabled={!authorized() || busy}
                          trackColor={{ false: '#9CA3AF', true: '#2563EB' }} thumbColor="#FFFFFF" value={save} onValueChange={setSave} />
                      </View>
                    ) : null}
                    {panel === 'address' ? (
                      <>
                        <TextField testID="address-label" style={styles.input} placeholder={t('Libellé (facultatif)')} maxLength={60} value={label} onChangeText={setLabel} />
                        {pickup ? <Text style={styles.hint}>{t('Départ enregistré : {place}', { place: pickup.label })}</Text> : null}
                        <TextField testID="address-place" style={styles.input} placeholder={t('Rechercher un autre départ')} value={place} onChangeText={setPlace} />
                        {place.trim().length >= PLACE_SEARCH_MIN_QUERY_LENGTH ? places.results.map((result, index) => (
                          <Pressable accessibilityRole="button" key={index} testID={`address-result-${index}`} onPress={() => {
                            setPickup({ label: result.label, position: result.position });
                            setPlace('');
                            setError('');
                          }}>
                            <Text style={styles.link}>{result.label}</Text>
                          </Pressable>
                        )) : null}
                      </>
                    ) : null}
                    <Text style={styles.hint}>{t('Vérifiez que le passager est joignable. Seul le chauffeur affecté recevra ses coordonnées.')}</Text>
                    <Button testID="passenger-next" label={t('Confirmer')} disabled={busy} onPress={submit} />
                  </>
                )}
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
              </ScrollView>
            </SafeAreaView>
            </Animated.View>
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
  sheet: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 12 },
  dragZone: { gap: 12, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 4 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { paddingVertical: 4, paddingRight: 4 },
  backText: { color: c.ink, fontSize: 24 },
  title: { flex: 1, color: c.ink, fontSize: 22, fontWeight: '700' },
  hint: { color: c.inkSoft },
  glyph: { width: 22, height: 20, justifyContent: 'center' },
  glyphHead: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, marginLeft: 3 },
  glyphShoulders: { width: 15, height: 8, marginTop: 2, borderWidth: 2, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomWidth: 0 },
  glyphPlus: { position: 'absolute', right: 0, top: -2, fontSize: 15, lineHeight: 16, fontWeight: '800' },
  beneficiary: { flexShrink: 1 },
  prefix: { color: c.inkSoft, fontSize: 12 },
  person: { color: c.ink, fontSize: 14, fontWeight: '700' },
  selector: {
    width: '45%', minHeight: 56, paddingHorizontal: 9, paddingVertical: 6, gap: 6,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16,
    backgroundColor: c.surface, borderColor: c.border, borderWidth: 1,
  },
  chevron: { width: 7, height: 7, borderRightWidth: 2, borderBottomWidth: 2, borderColor: c.muted, transform: [{ rotate: '45deg' }] },
  contacts: {
    alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999,
    backgroundColor: c.surfaceMuted,
  },
  contactsText: { color: c.ink, fontWeight: '700' },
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
