import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, makeStyles } from '@babana/ui';
import { ApiError, translateApiError } from '@babana/api-client';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { visibleFareLines } from '../components/fareBreakdown';
import { formatDistance, formatMoney, formatRideDate } from '../format';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * Facture d'une course payée (L6-10, version minimale de démonstration) : la pièce telle qu'émise
 * -- numéro, date, trajet, détail décomposé gelé à la commande, total payé en espèces -- et son
 * renvoi par email. Rien n'est recalculé ici (invariant 3) : tout vient de GET /rides/{id}/invoice.
 */

type Props = NativeStackScreenProps<ClientParamList, 'Invoice'>;

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; invoice: http.RideInvoiceResponse };

type SendState = { status: 'idle' } | { status: 'sending' } | { status: 'sent'; email: string } | { status: 'failed'; message: string };

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? translateApiError(cause) : fallback;
}

export function InvoiceScreen({ route }: Props) {
  const styles = useStyles();
  useLocale();
  const { rideId } = route.params;
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [send, setSend] = useState<SendState>({ status: 'idle' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const invoice = (await apiClient.request('rideInvoice', { pathParams: { id: rideId } })) as http.RideInvoiceResponse;
      setState({ status: 'loaded', invoice });
    } catch (cause) {
      setState({ status: 'error', message: errorMessage(cause, t('Impossible de charger la facture. Réessayez.')) });
    }
  }, [rideId]);

  useEffect(() => {
    load();
  }, [load]);

  async function sendByEmail() {
    setSend({ status: 'sending' });
    try {
      const sent = (await apiClient.request('sendInvoiceEmail', { pathParams: { id: rideId } })) as http.SendInvoiceEmailResponse;
      setSend({ status: 'sent', email: sent.email });
    } catch (cause) {
      setSend({ status: 'failed', message: errorMessage(cause, t("L'envoi a échoué. Réessayez.")) });
    }
  }

  if (state.status === 'loading') {
    return (
      <View style={styles.centered} testID="invoice-loading">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.centered} testID="invoice-error">
        <Text style={styles.error}>{state.message}</Text>
        <Button label={t('Réessayer')} variant="secondary" onPress={load} testID="invoice-retry" />
      </View>
    );
  }

  const { invoice } = state;
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="invoice-screen">
      {/* Maquette Stitch (29 novembre) : un reçu -- en-tête, itinéraire, détail du prix, total. */}
      <View style={styles.header}>
        <Text style={styles.caption}>{t('REÇU')}</Text>
        <Text style={styles.number} testID="invoice-number">
          {t('Facture {number}', { number: invoice.invoiceNumber })}
        </Text>
        <Text style={styles.meta}>
          {t('Course {reference}', { reference: invoice.reference })} · {formatRideDate(invoice.rideDate)}
        </Text>
      </View>

      <View style={styles.block}>
        <View style={styles.stop}>
          <View style={[styles.dot, styles.dotFrom]} />
          <Text style={styles.line}>{t('Départ : {place}', { place: invoice.pickupLabel ?? '—' })}</Text>
        </View>
        <View style={styles.connector} />
        <View style={styles.stop}>
          <View style={[styles.dot, styles.dotTo]} />
          <Text style={styles.line}>{t('Arrivée : {place}', { place: invoice.dropoffLabel ?? '—' })}</Text>
        </View>
        {invoice.distanceMeters !== null ? <Text style={styles.meta}>{formatDistance(invoice.distanceMeters)}</Text> : null}
        {invoice.driverName ? <Text style={styles.meta}>{t('Chauffeur : {name}', { name: invoice.driverName })}</Text> : null}
      </View>

      <View style={styles.breakdown} testID="invoice-breakdown">
        {visibleFareLines(invoice.breakdown).map((line) => (
          <View style={styles.breakdownRow} key={line.key}>
            <Text style={styles.breakdownLabel}>{t(line.label)}</Text>
            <Text style={styles.breakdownValue}>
              {`${line.subtract ? '-' : ''}${formatMoney(Math.abs(Number(invoice.breakdown[line.key])))}`}
            </Text>
          </View>
        ))}
        <View style={[styles.breakdownRow, styles.totalRow]}>
          <Text style={styles.total}>{t('Total')}</Text>
          <Text style={styles.total} testID="invoice-total">
            {formatMoney(invoice.amount)}
          </Text>
        </View>
        <Text style={styles.payment}>{t('Payé en espèces au chauffeur')}</Text>
      </View>

      {invoice.email ? (
        <Button
          testID="invoice-send-email"
          label={send.status === 'sending' ? t('Envoi…') : t('Recevoir par email')}
          variant="secondary"
          onPress={sendByEmail}
          disabled={send.status === 'sending'}
        />
      ) : (
        <Text style={styles.meta} testID="invoice-no-email">
          {t('Aucune adresse email n’est associée à votre compte.')}
        </Text>
      )}
      {send.status === 'sent' ? (
        <Text style={styles.success} testID="invoice-sent">
          {t('Facture envoyée à {email}', { email: send.email })}
        </Text>
      ) : null}
      {send.status === 'failed' ? (
        <Text style={styles.error} testID="invoice-send-error">
          {send.message}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  header: { gap: 4, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.brandBorder, backgroundColor: c.brandSoft },
  caption: { color: c.brandText, fontSize: 12, fontWeight: '700', letterSpacing: 1.1 },
  number: { fontSize: 20, fontWeight: '800', color: c.ink },
  meta: { color: c.muted },
  block: { gap: 4, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotFrom: { backgroundColor: c.brand },
  dotTo: { backgroundColor: c.ink },
  connector: { width: 2, height: 10, marginLeft: 4, backgroundColor: c.border },
  line: { flex: 1, color: c.ink, fontWeight: '600' },
  breakdown: { gap: 6, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between' },
  breakdownLabel: { color: c.inkSoft },
  breakdownValue: { color: c.inkSoft, fontVariant: ['tabular-nums'] },
  totalRow: { marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border },
  total: { fontSize: 20, fontWeight: '800', color: c.ink },
  payment: { marginTop: 4, color: c.inkSoft, fontWeight: '600' },
  success: { color: c.brandText, fontWeight: '600' },
  error: { color: c.dangerText, textAlign: 'center' },
}));
