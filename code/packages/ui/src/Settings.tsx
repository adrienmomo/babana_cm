import React from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { makeStyles, useTheme } from './theme';
import { t, useT } from '@babana/i18n';

/**
 * Paramètres des deux apps (SETTINGS, 20 décembre) : des groupes titrés, chacun une carte de lignes
 * -- un lien (libellé, détail, valeur, chevron) ou un interrupteur. Rien de propre à une app ici :
 * chaque app compose ses groupes dans son écran `Settings`.
 */
export function SettingsSection({ title, children, testID }: { title: string; children: React.ReactNode; testID?: string }) {
  const styles = useStyles();
  const t = useT();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section} testID={testID}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.card}>
        {rows.map((row, index) => (
          <View key={index}>
            {index > 0 ? <View style={styles.separator} /> : null}
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

export function SettingsRow({
  testID,
  label,
  detail,
  value,
  onPress,
  destructive,
}: {
  testID: string;
  label: string;
  detail?: string;
  value?: string;
  onPress?: () => void;
  destructive?: boolean;
}) {
  const styles = useStyles();
  const t = useT();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityHint={detail}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <View style={styles.text}>
        <Text style={[styles.label, destructive ? styles.destructive : null]}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {value ? (
        <Text style={styles.value} testID={`${testID}-value`}>
          {value}
        </Text>
      ) : null}
      {onPress ? <Text style={styles.chevron}>›</Text> : null}
    </Pressable>
  );
}

export function SettingsSwitch({
  testID,
  label,
  detail,
  value,
  onValueChange,
}: {
  testID: string;
  label: string;
  detail?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}) {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  // Toute la ligne bascule (vu sur émulateur : un appui sur le libellé ne faisait rien).
  return (
    <Pressable
      testID={`${testID}-row`}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <View style={styles.text}>
        <Text style={styles.label}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.brand }}
        thumbColor={colors.surface}
      />
    </Pressable>
  );
}

/** « 1.9 (10) » ; sans version posée au build (développement, Metro) : « développement ». */
export function formatAppVersion(name: string | undefined, code: string | undefined): string {
  if (!name) return t('développement');
  return code ? `${name} (${code})` : name;
}

/**
 * Version de l'app, en bas des Paramètres -- celle que l'assistance demande. Texte sélectionnable :
 * un appui long la copie (le menu du système), sans dépendance de presse-papiers.
 */
export function AppVersion({ name, code, testID = 'app-version' }: { name?: string; code?: string; testID?: string }) {
  const styles = useStyles();
  const t = useT();
  return (
    <View style={styles.version}>
      <Text style={styles.versionLabel}>{t('Version de l’application')}</Text>
      <Text selectable style={styles.versionValue} testID={testID}>
        {formatAppVersion(name, code)}
      </Text>
      <Text style={styles.versionHint}>{t('Appui long sur le numéro pour le copier')}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  section: { gap: 8 },
  sectionTitle: { color: c.ink, fontSize: 17, fontWeight: '800', paddingHorizontal: 4 },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, paddingHorizontal: 16 },
  separator: { height: 1, backgroundColor: c.border },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: 2 },
  label: { color: c.ink, fontSize: 16, fontWeight: '600' },
  destructive: { color: c.dangerText },
  detail: { color: c.muted, fontSize: 13 },
  value: { color: c.inkSoft, fontSize: 15 },
  chevron: { color: c.subtle, fontSize: 22 },
  version: { alignItems: 'center', gap: 2, paddingVertical: 8 },
  versionLabel: { color: c.muted, fontSize: 13 },
  versionValue: { color: c.ink, fontSize: 15, fontWeight: '700' },
  versionHint: { color: c.subtle, fontSize: 12 },
}));
