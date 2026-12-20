import * as fs from 'fs';
import * as path from 'path';
import type { Catalog } from './translate';

/**
 * Filet contre l'oubli (CLAUDE.md) : relève dans le code chaque texte passé à `t()`, `tl()` ou à
 * `plural()` sous forme littérale, pour qu'un test d'espace de travail échoue quand l'un d'eux n'a
 * pas sa traduction. Hors bundle (Node seulement) : `@babana/i18n/dist/testing`.
 *
 * Seuls les littéraux sont lisibles ici. Un texte qui passe par une constante (un catalogue de
 * messages d'erreur, une table de libellés) se vérifie par un test sur la constante elle-même.
 */
const STRING = String.raw`'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\x60(?:\\.|[^\x60\\$])*\x60`;
const T_CALL = new RegExp(String.raw`(?<![\w.$])tl?\(\s*(${STRING})`, 'g');
const PLURAL_CALL = new RegExp(String.raw`\bplural\(`, 'g');
const LITERAL = new RegExp(STRING, 'g');

function unquote(literal: string): string {
  const body = literal.slice(1, -1);
  return body.replace(/\\(n|t|\\|'|"|`)/g, (_whole, char: string) =>
    char === 'n' ? '\n' : char === 't' ? '\t' : char
  );
}

function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out;
}

/** Les textes source littéraux de `t()` et `plural()` trouvés sous ces dossiers, avec leur fichier. */
export function collectSourceTexts(roots: readonly string[]): Map<string, string> {
  const texts = new Map<string, string>();
  for (const root of roots) {
    for (const file of sourceFiles(root)) {
      const code = fs.readFileSync(file, 'utf8');
      for (const match of code.matchAll(T_CALL)) {
        texts.set(unquote(match[1]!), file);
      }
      for (const match of code.matchAll(PLURAL_CALL)) {
        // Les deux formes sont les deux premiers littéraux après le compte.
        const window = code.slice(match.index! + match[0].length, match.index! + match[0].length + 600);
        const literals = [...window.matchAll(LITERAL)].slice(0, 2);
        for (const literal of literals) texts.set(unquote(literal[0]), file);
      }
    }
  }
  return texts;
}

/** Les textes sans traduction dans `catalog`, chacun avec le fichier où il apparaît. */
export function missingTranslations(roots: readonly string[], catalog: Catalog): string[] {
  return [...collectSourceTexts(roots)]
    .filter(([text]) => catalog[text] === undefined)
    .map(([text, file]) => `${path.basename(file)} : « ${text} »`);
}

/**
 * Les traductions que plus aucun texte n'appelle -- restes d'un texte modifié en français sans
 * que sa traduction suive. `alsoUsed` : les textes qui passent par une constante.
 */
export function unusedTranslations(roots: readonly string[], catalog: Catalog, alsoUsed: Iterable<string> = []): string[] {
  const used = new Set([...collectSourceTexts(roots).keys(), ...alsoUsed]);
  return Object.keys(catalog).filter((text) => !used.has(text));
}

/**
 * Les `{param}` doivent être les mêmes de part et d'autre : une traduction qui perd `{amount}`
 * affiche un montant vide ; une qui en invente un affiche « {amount} » tel quel.
 */
export function placeholderMismatches(catalog: Catalog): string[] {
  const names = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',');
  return Object.entries(catalog)
    .filter(([source, translation]) => names(source) !== names(translation))
    .map(([source, translation]) => `« ${source} » -> « ${translation} »`);
}

/** Racine du monorepo (`code/`), depuis ce fichier (`packages/i18n/dist/testing.js`). */
const MONOREPO_ROOT = path.resolve(__dirname, '../../..');

/** Le dossier source d'un paquet partagé (`ui` -> `code/packages/ui/src`) -- pour les tests des apps. */
export function packageSource(name: string): string {
  return path.join(MONOREPO_ROOT, 'packages', name, 'src');
}

/** Le dossier source d'une app (`client` -> `code/apps/client/src`). */
export function appSource(name: string): string {
  return path.join(MONOREPO_ROOT, 'apps', name, 'src');
}
