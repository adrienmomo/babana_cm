import React from 'react';
import { Linking, Pressable, Share, Text, View } from 'react-native';
import type { http } from '@babana/contracts';
import { makeStyles } from '@babana/ui';
import { shareMessage, smsShareUrl, whatsappShareUrl } from '../trustedContacts';
import { t, useLocale } from '@babana/i18n';

/**
 * Envoyer le lien de suivi à ses contacts de confiance (TRUSTED-CONTACTS, 20 décembre) : un geste
 * par contact -- WhatsApp ou SMS déjà rédigés, envoyés depuis le téléphone du client (aucun SMS du
 * serveur) -- et « Autre application » pour le sélecteur natif.
 */
export function TrustedContactShare({ url, contacts }: { url: string; contacts: readonly http.TrustedContact[] }) {
  const styles = useStyles();
  useLocale();
  const open = (target: string) => Linking.openURL(target).catch(() => undefined);
  return (
    <View style={styles.card} testID="trusted-share">
      <Text style={styles.title}>{t('Envoyer le lien de suivi')}</Text>
      {contacts.map((contact) => (
        <View key={contact.id} style={styles.row} testID={`trusted-share-${contact.id}`}>
          <Text style={styles.name} numberOfLines={1}>
            {contact.name}
          </Text>
          <Pressable testID={`trusted-share-${contact.id}-whatsapp`} accessibilityRole="button" accessibilityLabel={t('WhatsApp à {name}', { name: contact.name })} onPress={() => open(whatsappShareUrl(contact.phone, url))} style={styles.chip}>
            <Text style={styles.chipLabel}>{'WhatsApp'}</Text>
          </Pressable>
          <Pressable testID={`trusted-share-${contact.id}-sms`} accessibilityRole="button" accessibilityLabel={t('SMS à {name}', { name: contact.name })} onPress={() => open(smsShareUrl(contact.phone, url))} style={styles.chip}>
            <Text style={styles.chipLabel}>SMS</Text>
          </Pressable>
        </View>
      ))}
      <Pressable testID="trusted-share-other" accessibilityRole="button" onPress={() => Share.share({ message: shareMessage(url) }).catch(() => undefined)} style={styles.other}>
        <Text style={styles.otherLabel}>{t('Autre application…')}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  title: { color: c.ink, fontSize: 15, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, color: c.ink, fontSize: 15, fontWeight: '600' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: c.brandBorder, backgroundColor: c.brandSoft, justifyContent: 'center' },
  chipLabel: { color: c.brandText, fontWeight: '700' },
  other: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
  otherLabel: { color: c.info, fontWeight: '700' },
}));
