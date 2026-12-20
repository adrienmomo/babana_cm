import React, { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { makeStyles } from './theme';
import { useT } from '@babana/i18n';

/**
 * Aide et assistance (HELP, 20 décembre), commune aux deux apps : joindre l'agence (appel,
 * WhatsApp, heures -- ce que le back-office a réglé, rien d'autre) et les questions fréquentes,
 * dépliées une à une. `Linking` ouvre le composeur ou WhatsApp, et marche aussi sur l'export web.
 */
export interface SupportContact {
  phone: string | null;
  whatsapp: string | null;
  hours: string | null;
}

export interface FaqItem {
  id: number;
  question: string;
  answer: string;
}

/** `+237 699 00 00 00` -> `https://wa.me/237699000000` (chiffres seulement). */
export function whatsappUrl(number: string): string {
  return `https://wa.me/${number.replace(/\D/g, '')}`;
}

export function telUrl(number: string): string {
  return `tel:${number.replace(/[^\d+]/g, '')}`;
}

function open(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}

export function SupportContactCard({ contact }: { contact: SupportContact }) {
  const styles = useStyles();
  const t = useT();
  if (!contact.phone && !contact.whatsapp) {
    return (
      <View style={styles.card} testID="support-contact-none">
        <Text style={styles.muted}>{t('Les coordonnées de l’agence ne sont pas encore disponibles.')}</Text>
      </View>
    );
  }
  return (
    <View style={styles.card} testID="support-contact">
      <Text style={styles.title}>{t('Joindre l’agence')}</Text>
      {contact.phone ? (
        <Pressable testID="support-call" accessibilityRole="button" onPress={() => open(telUrl(contact.phone ?? ''))} style={[styles.button, styles.primary]}>
          <Text style={styles.primaryLabel}>{t('Appeler l’agence')}</Text>
        </Pressable>
      ) : null}
      {contact.whatsapp ? (
        <Pressable testID="support-whatsapp" accessibilityRole="button" onPress={() => open(whatsappUrl(contact.whatsapp ?? ''))} style={[styles.button, styles.secondary]}>
          <Text style={styles.secondaryLabel}>{t('Écrire sur WhatsApp')}</Text>
        </Pressable>
      ) : null}
      {contact.hours ? (
        <Text style={styles.muted} testID="support-hours">
          {contact.hours}
        </Text>
      ) : null}
    </View>
  );
}

export function FaqList({ items }: { items: readonly FaqItem[] }) {
  const styles = useStyles();
  const t = useT();
  const [openId, setOpenId] = useState<number | null>(null);
  if (items.length === 0) return null;
  return (
    <View style={styles.card} testID="faq">
      <Text style={styles.title}>{t('Questions fréquentes')}</Text>
      {items.map((item, index) => {
        const expanded = item.id === openId;
        return (
          <View key={item.id} style={index > 0 ? styles.divider : null}>
            <Pressable
              testID={`faq-${item.id}`}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpenId(expanded ? null : item.id)}
              style={styles.question}
            >
              <Text style={styles.questionLabel}>{item.question}</Text>
              <Text style={styles.chevron}>{expanded ? '−' : '+'}</Text>
            </Pressable>
            {expanded ? (
              <Text style={styles.answer} testID={`faq-${item.id}-answer`}>
                {item.answer}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 16, gap: 10 },
  title: { color: c.ink, fontSize: 17, fontWeight: '800' },
  muted: { color: c.muted, fontSize: 14, textAlign: 'center' },
  button: { minHeight: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  primary: { backgroundColor: c.brand, borderColor: c.brand },
  primaryLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
  secondary: { backgroundColor: c.surface, borderColor: c.brandBorder },
  secondaryLabel: { color: c.brandText, fontSize: 16, fontWeight: '700' },
  divider: { borderTopWidth: 1, borderColor: c.border },
  question: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  questionLabel: { flex: 1, color: c.ink, fontSize: 15, fontWeight: '700' },
  chevron: { color: c.brandText, fontSize: 22, fontWeight: '700', width: 20, textAlign: 'center' },
  answer: { color: c.inkSoft, fontSize: 15, lineHeight: 21, paddingBottom: 12 },
}));
