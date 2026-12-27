// Écran blanc de l'app Client (4 décembre, vu sur de vrais téléphones avec la dernière version,
// reproduit sur émulateur) : l'accueil montrait la carte et rien dessous -- ni départ, ni arrivée,
// ni bouton. La feuille du bas entrait par une animation d'entrée Reanimated (`entering`, glissée
// depuis le bord de l'écran) ; une animation d'entrée, de sortie ou de mise en page part d'un état
// caché (hors écran, transparent) et ne rend l'élément visible que si elle s'exécute. Animations
// du système coupées (options pour développeurs, économiseur de batterie, accessibilité), elle ne
// s'exécute pas : la feuille reste hors écran. Vu aussi une fois sans aucun réglage particulier.
//
// Règle : aucun élément ne dépend d'une animation pour être visible. Plus aucune prop `entering`,
// `exiting` ou `layout` dans le code des apps ni dans @babana/ui -- aussi interdit par le lint
// (`.eslintrc.cjs`). Les entrées revenues le 22 décembre (MOTION) passent par `Appear`
// (packages/ui/src/Appear.tsx), qui part toujours d'un état visible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

for (const [name, dir] of [['app client', 'apps/client/src'], ['app driver', 'apps/driver/src'], ['@babana/ui', 'packages/ui/src']] as const) {
  test(`${name} : aucun élément n'attend une animation d'entrée, de sortie ou de mise en page pour être visible`, () => {
    const offenders = sources(join(root, dir)).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => /\b(entering|exiting|layout)=\{/.test(line))
        .map(({ line, index }) => `${relative(root, file)}:${index + 1}: ${line.trim()}`)
    );
    assert.deepEqual(offenders, []);
  });
}
