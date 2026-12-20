import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { ApiError, translateApiError } from '@babana/api-client';
import { Button, ConfirmDialog, TextField, makeStyles } from '@babana/ui';
import { addTrustedContact, deleteTrustedContact, fetchTrustedContacts } from '../trustedContacts';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Contacts de confiance » (TRUSTED-CONTACTS, 20 décembre), depuis le profil : les proches à qui
 * envoyer d'un geste le lien de suivi d'une course ; le premier est le contact d'urgence recopié
 * sur une alerte. Ajout par nom et numéro (le serveur normalise et refuse un numéro invalide),
 * suppression confirmée.
 */
type Props = NativeStackScreenProps<ClientParamList, 'TrustedContacts'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; contacts: http.TrustedContact[] };

export function TrustedContactsScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<http.TrustedContact | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'loaded', contacts: await fetchTrustedContacts() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    if (!name.trim() || !phone.trim() || adding || state.status !== 'loaded') return;
    setAdding(true);
    setAddError(null);
    try {
      const contact = await addTrustedContact({ name: name.trim(), phone: phone.trim() });
      setState({ status: 'loaded', contacts: [...state.contacts, contact] });
      setName('');
      setPhone('');
    } catch (cause) {
      setAddError(
        cause instanceof ApiError && cause.code === 'VALIDATION_ERROR'
          ? t('Vérifiez le numéro : au format international, par exemple +237 6XX XX XX XX.')
          : cause instanceof ApiError
            ? translateApiError(cause)
            : t('Le contact n’a pas pu être ajouté. Vérifiez votre connexion et réessayez.')
      );
    } finally {
      setAdding(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      setState({ status: 'loaded', contacts: await deleteTrustedContact(deleting.id) });
      setDeleting(null);
    } catch (cause) {
      setDeleteError(cause instanceof ApiError ? translateApiError(cause) : t('Le contact n’a pas pu être supprimé. Vérifiez votre connexion.'));
    } finally {
      setDeleteBusy(false);
    }
  }

  if (state.status === 'loading') return <ActivityIndicator style={styles.loading} testID="trusted-loading" />;
  if (state.status === 'error') {
    return (
      <Pressable testID="trusted-error" accessibilityRole="button" onPress={load} style={styles.container}>
        <Text style={styles.error}>{t('Vos contacts n’ont pas pu être chargés. Toucher pour réessayer.')}</Text>
      </Pressable>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="trusted-screen" keyboardShouldPersistTaps="handled">
      <Text style={styles.intro}>
        {t('Pendant une course, envoyez-leur le lien de suivi d’un geste, par WhatsApp ou SMS. Le premier est votre contact d’urgence.')}
      </Text>
      {state.contacts.length > 0 ? (
        <View style={styles.card}>
          {state.contacts.map((contact, index) => (
            <View key={contact.id} style={[styles.row, index > 0 ? styles.divider : null]} testID={`trusted-${contact.id}`}>
              <View style={styles.rowText}>
                <Text style={styles.name}>{contact.name}</Text>
                <Text style={styles.phone}>{index === 0 ? t('{phone} · contact d’urgence', { phone: contact.phone }) : contact.phone}</Text>
              </View>
              <Pressable
                testID={`trusted-${contact.id}-delete`}
                accessibilityRole="button"
                accessibilityLabel={t('Supprimer {name}', { name: contact.name })}
                onPress={() => {
                  setDeleteError(null);
                  setDeleting(contact);
                }}
                style={styles.delete}
              >
                <Text style={styles.deleteLabel}>{t('Supprimer')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.empty} testID="trusted-empty">
          {t('Aucun contact pour le moment.')}
        </Text>
      )}

      <View style={[styles.card, styles.form]}>
        <Text style={styles.formTitle}>{t('Ajouter un contact')}</Text>
        <TextField testID="trusted-name" placeholder={t('Nom (ex. : Maman)')} value={name} onChangeText={(text) => setName(text.slice(0, 40))} />
        <TextField testID="trusted-phone" placeholder={t('Numéro (+237 6XX XX XX XX)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        {addError ? (
          <Text style={styles.error} testID="trusted-add-error">
            {addError}
          </Text>
        ) : null}
        <Button testID="trusted-add" label={adding ? t('Ajout…') : t('Ajouter')} onPress={add} disabled={!name.trim() || !phone.trim() || adding} />
      </View>

      <ConfirmDialog
        visible={deleting !== null}
        title={t('Supprimer « {name} » ?', { name: deleting?.name ?? '' })}
        confirmLabel={t('Supprimer')}
        busy={deleteBusy}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        testID="trusted-delete-dialog"
      />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  loading: { flex: 1 },
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  intro: { color: c.inkSoft, fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, minHeight: 64 },
  divider: { borderTopWidth: 1, borderColor: c.border },
  rowText: { flex: 1, gap: 2, paddingVertical: 10 },
  name: { color: c.ink, fontSize: 16, fontWeight: '700' },
  phone: { color: c.inkSoft, fontSize: 14 },
  delete: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14 },
  deleteLabel: { color: c.dangerText, fontSize: 14, fontWeight: '600' },
  empty: { color: c.muted, textAlign: 'center' },
  form: { padding: 14, gap: 10 },
  formTitle: { color: c.ink, fontSize: 16, fontWeight: '800' },
  error: { color: c.dangerText, textAlign: 'center' },
}));
