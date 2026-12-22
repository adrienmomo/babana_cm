import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { ApiError, translateApiError } from '@babana/api-client';
import { Button, TextField } from '@babana/ui';
import { fetchWallet, requestWalletOperation } from '../api/cash';
import { formatMoney, formatRideDate } from '../format';
import { makeStyles, radius } from '../theme';
import { BigFigure, Card, Chip, IconTile, SectionLabel } from '../components/kit';
import { PressableScale } from '../components/PressableScale';
import type { DriverParamList } from '../navigation/types';
import { localeTag, t, tl, useLocale } from '@babana/i18n';

/**
 * « Solde » (28 novembre, maquette du maître d'ouvrage) : le solde, les fonds disponibles au
 * retrait, la limite avant blocage, trois actions (Recharger, Retirer des fonds, Plus), et
 * l'historique des opérations -- demandes en cours ou refusées d'abord, puis les mouvements.
 *
 * « Solde », jamais « solde prépayé » (demande du 28 novembre). Recharger et retirer n'envoient
 * qu'une demande : l'agence la valide quand l'argent change de mains, et le mouvement apparaît
 * alors. Tout ce qui est affiché vient d'Odoo (`GET /drivers/me/wallet`) -- fonds disponibles,
 * marge et blocage compris (invariant 3).
 */
type Props = NativeStackScreenProps<DriverParamList, 'Wallet'>;

type Sheet = 'topup' | 'withdrawal' | 'more' | null;

const NETWORK_ERROR = tl('Connexion impossible. Vérifiez votre réseau et réessayez.');

export const MOVEMENT_LABELS: Record<http.WalletMovement['type'], string> = {
  topup: tl('Recharge'),
  commission: tl('Commission de course'),
  adjustment: tl('Ajustement'),
  referral: tl('Prime de parrainage'),
  withdrawal: tl('Retrait'),
};

const REQUEST_LABELS: Record<http.WalletRequest['type'], string> = {
  topup: tl('Recharge demandée'),
  withdrawal: tl('Retrait demandé'),
};

const MOVEMENT_GLYPHS: Record<http.WalletMovement['type'], string> = {
  topup: '+',
  commission: '%',
  adjustment: '±',
  referral: '★',
  withdrawal: '↑',
};

/** « 4 930 FCFA » ou « −70 FCFA » / « +5 000 FCFA » pour un mouvement. */
function signedMoney(amount: number): string {
  return amount > 0 ? `+${formatMoney(amount)}` : formatMoney(amount).replace('-', '−');
}

export function WalletScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [wallet, setWallet] = useState<http.DriverWalletResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    fetchWallet().then(setWallet, () => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function open(next: Sheet) {
    setAmount('');
    setError(null);
    setSheet(next);
  }

  async function submit() {
    if (sheet !== 'topup' && sheet !== 'withdrawal') return;
    const value = Number(amount);
    if (!Number.isInteger(value) || value <= 0) {
      setError(t('Indiquez un montant en FCFA.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setWallet(await requestWalletOperation(sheet, value));
      setSheet(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? translateApiError(cause) : t(NETWORK_ERROR));
    } finally {
      setBusy(false);
    }
  }

  if (!wallet) {
    return (
      <View style={styles.centered}>
        {failed ? (
          <Pressable testID="wallet-retry" accessibilityRole="button" onPress={load}>
            <Text style={styles.muted}>{t('Solde indisponible pour le moment. Toucher pour réessayer.')}</Text>
          </Pressable>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  }

  // Les demandes effectuées sont déjà dans les mouvements : seules les autres s'affichent à part.
  const openRequests = wallet.requests.filter((request) => request.state !== 'done');
  const empty = openRequests.length === 0 && wallet.movements.length === 0;

  return (
    <>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        {/* Maquette Stitch (29 novembre) : le solde en carte vedette, les trois actions en tuiles
            dessous, puis la limite et l'historique en cartes. */}
        <Card tone="brand" index={0}>
          <SectionLabel trailing={<View style={[styles.liveDot, wallet.blocked ? styles.liveDotBlocked : null]} />}>{t('Solde')}</SectionLabel>
          <BigFigure testID="wallet-balance" value={formatMoney(wallet.balance)} danger={wallet.blocked} size={44} />
          <View testID="wallet-available">
            <Text style={styles.availableText}>{t('Fonds disponibles · {amount}', { amount: formatMoney(wallet.availableForWithdrawal) })}</Text>
          </View>
          <View style={styles.actions}>
            <Action testID="wallet-topup" symbol="+" label={t('Recharger')} primary onPress={() => open('topup')} />
            <Action testID="wallet-withdraw" symbol="↑" label={t('Retirer des fonds')} onPress={() => open('withdrawal')} />
            <Action testID="wallet-more" symbol="•••" label={t('Plus')} onPress={() => open('more')} />
          </View>
        </Card>

        <SectionLabel>{t('Limite du solde')}</SectionLabel>
        <Card index={1} testID="wallet-limit">
          <View style={styles.limitRow}>
            <IconTile glyph={wallet.blocked ? '!' : '✓'} tone={wallet.blocked ? 'danger' : 'brand'} />
            <View style={styles.limitText}>
              <Text style={styles.limitTitle} testID="wallet-limit-title">
                {wallet.blocked ? t('Solde insuffisant') : t('Tout semble être en ordre')}
              </Text>
              <Text style={styles.limitSubtitle} testID="wallet-limit-subtitle">
                {wallet.blocked
                  ? t('Limite : {limit} · rechargez pour passer en ligne', { limit: formatMoney(wallet.minimumBalance) })
                  : t('Limite : {limit} · {margin} avant le blocage', {
                      limit: formatMoney(wallet.minimumBalance),
                      margin: formatMoney(wallet.marginBeforeBlock),
                    })}
              </Text>
            </View>
          </View>
        </Card>

        <SectionLabel>{t('Historique des opérations')}</SectionLabel>
        {empty ? (
          <Card index={2} testID="wallet-history-empty" style={styles.empty}>
            <Text style={styles.emptyTitle}>{t('Aucun résultat')}</Text>
            <Text style={styles.muted}>{t("Vous n'avez pas encore effectué d'opérations")}</Text>
          </Card>
        ) : null}
        {openRequests.map((request, rowIndex) => (
          <Card index={rowIndex + 2} key={`request-${request.id}`} style={styles.line} testID={`wallet-request-${request.id}`}>
            <IconTile glyph={request.type === 'topup' ? '+' : '↑'} tone={request.state === 'rejected' ? 'danger' : 'warning'} />
            <View style={styles.lineText}>
              <Text style={styles.lineTitle}>{t(REQUEST_LABELS[request.type])}</Text>
              <Text style={[styles.lineSubtitle, request.state === 'rejected' ? styles.danger : null]}>
                {request.state === 'pending'
                  ? `${formatRideDate(request.at)} · ${t("en attente de l'agence")}`
                  : request.rejectReason
                    ? t('Refusée : {reason}', { reason: request.rejectReason })
                    : t('Refusée')}
              </Text>
            </View>
            <View style={styles.lineEnd}>
              <Text style={[styles.lineAmount, styles.pending]}>{formatMoney(request.amount)}</Text>
              <Chip
                label={request.state === 'pending' ? t('En attente') : t('Refusée')}
                tone={request.state === 'pending' ? 'warning' : 'danger'}
              />
            </View>
          </Card>
        ))}
        {wallet.movements.map((movement, index) => (
          <Card index={index + 2 + openRequests.length} key={`movement-${index}`} style={styles.line} testID="wallet-movement">
            <IconTile glyph={MOVEMENT_GLYPHS[movement.type]} tone={movement.amount > 0 ? 'brand' : 'neutral'} />
            <View style={styles.lineText}>
              <Text style={styles.lineTitle}>{t(MOVEMENT_LABELS[movement.type])}</Text>
              <Text style={styles.lineSubtitle}>
                {formatRideDate(movement.at)}
                {movement.reference ? ` · ${t('reçu {reference}', { reference: movement.reference })}` : ''}
              </Text>
            </View>
            <Text style={[styles.lineAmount, movement.amount > 0 ? styles.credit : null]}>{signedMoney(movement.amount)}</Text>
          </Card>
        ))}
      </ScrollView>

      <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        {/* Le montant se tape au clavier : en edge-to-edge, la fenêtre ne rétrécit plus sous lui. */}
        <KeyboardAvoidingView style={styles.keyboard} behavior="padding">
        <Pressable style={styles.backdrop} onPress={() => (busy ? undefined : setSheet(null))} testID="wallet-sheet-backdrop">
          {/* Edge-to-edge (18 décembre) : la feuille s'arrête au-dessus de la barre de navigation. */}
          <SafeAreaView edges={['bottom']} style={styles.sheetArea}>
          <Pressable style={styles.sheet} onPress={() => undefined} testID="wallet-sheet">
            {sheet === 'more' ? (
              <>
                <Text style={styles.sheetTitle}>{t('Comment fonctionne le solde')}</Text>
                <Text style={styles.sheetBody} testID="wallet-commission">
                  {t(
                    "Chaque course terminée débite {percent} % de son prix. Au-dessous de la limite, le passage en ligne est refusé jusqu'à la prochaine recharge.",
                    { percent: wallet.commissionRatePercent.toLocaleString(localeTag()) }
                  )}
                </Text>
              </>
            ) : (
              <>
                <Text style={styles.sheetTitle}>{sheet === 'topup' ? t('Recharger le solde') : t('Retirer des fonds')}</Text>
                <Text style={styles.sheetBody}>
                  {sheet === 'topup'
                    ? t("Indiquez le montant que vous déposerez à l'agence. Votre solde est crédité quand l'agence vous remet le reçu.")
                    : t("Disponible : {amount}. L'agence vous remet les espèces et débite votre solde.", {
                        amount: formatMoney(wallet.availableForWithdrawal),
                      })}
                </Text>
                <TextField
                  testID="wallet-amount"
                  value={amount}
                  onChangeText={(text) => setAmount(text.replace(/[^0-9]/g, ''))}
                  placeholder={t('Montant en FCFA')}
                  keyboardType="number-pad"
                  maxLength={9}
                  autoFocus
                  style={styles.input}
                />
                {error ? (
                  <Text style={styles.error} testID="wallet-error">
                    {error}
                  </Text>
                ) : null}
                {busy ? (
                  <ActivityIndicator />
                ) : (
                  <Button testID="wallet-submit" label={t('Envoyer la demande')} onPress={submit} disabled={!amount} />
                )}
              </>
            )}
          </Pressable>
          </SafeAreaView>
        </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

function Action({
  testID,
  symbol,
  label,
  onPress,
  primary,
}: {
  testID: string;
  symbol: string;
  label: string;
  onPress: () => void;
  primary?: boolean;
}) {
  const styles = useStyles();
  useLocale();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.action, primary ? styles.actionPrimary : null]}
    >
      <Text style={[styles.actionSymbol, primary ? styles.onBrand : null]}>{symbol}</Text>
      <Text style={[styles.actionLabel, primary ? styles.onBrand : null]} numberOfLines={2}>
        {label}
      </Text>
    </PressableScale>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: c.canvas },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.brand },
  liveDotBlocked: { backgroundColor: c.danger },
  availableText: { color: c.inkSoft, fontSize: 14, fontWeight: '500' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  action: {
    flex: 1,
    minHeight: 76,
    borderRadius: 16,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  actionPrimary: { backgroundColor: c.brand, borderColor: c.brand },
  actionSymbol: { color: c.ink, fontSize: 22, fontWeight: '700' },
  actionLabel: { color: c.ink, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  onBrand: { color: c.onBrand },
  limitRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  limitText: { flex: 1, gap: 2 },
  limitTitle: { color: c.ink, fontSize: 16, fontWeight: '700' },
  limitSubtitle: { color: c.inkSoft, fontSize: 14 },
  empty: { alignItems: 'center', gap: 4 },
  emptyTitle: { color: c.ink, fontSize: 17, fontWeight: '600' },
  muted: { color: c.muted, fontSize: 14, textAlign: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  lineText: { flex: 1, gap: 2 },
  lineEnd: { alignItems: 'flex-end', gap: 4 },
  lineTitle: { color: c.ink, fontSize: 15, fontWeight: '700' },
  lineSubtitle: { color: c.muted, fontSize: 13 },
  lineAmount: { color: c.ink, fontSize: 15, fontWeight: '800' },
  credit: { color: c.brandText },
  pending: { color: c.warningText },
  danger: { color: c.dangerText },
  keyboard: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  sheetArea: { backgroundColor: c.surface },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    padding: 20,
    paddingBottom: 28,
    gap: 14,
  },
  sheetTitle: { color: c.ink, fontSize: 20, fontWeight: '700' },
  sheetBody: { color: c.inkSoft, fontSize: 15, lineHeight: 21 },
  input: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 22,
    fontWeight: '700',
    backgroundColor: c.surfaceMuted,
  },
  error: { color: c.dangerText, fontSize: 15 },
}));
