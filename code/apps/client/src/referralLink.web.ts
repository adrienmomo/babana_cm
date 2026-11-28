/**
 * Export web (D46) : le QR code du chauffeur porte `https://<domaine>/r/<CODE>`, que Caddy sert par
 * le repli SPA. Le code est lu une fois au chargement, l'adresse ramenée à `/` -- le reste de l'app
 * ne voit jamais ce chemin --, puis gardé dans l'onglet jusqu'à ce que le client l'ait validé : la
 * connexion par SMS passe entre les deux.
 */
const STORAGE_KEY = 'babana.pendingReferralCode';
const LINK_PATTERN = /^\/r\/([A-Za-z0-9-]{1,32})\/?$/;

// Surface minimale du navigateur : le tsconfig de l'app (React Native) n'inclut pas `lib.dom`.
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
interface BrowserWindow {
  location: { pathname: string };
  history: { replaceState(data: unknown, unused: string, url: string): void };
  sessionStorage: StorageLike;
}

function browser(): BrowserWindow | null {
  return (globalThis as { window?: BrowserWindow }).window ?? null;
}

function storage(): StorageLike | null {
  try {
    return browser()?.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function readFromLocation(): string | null {
  const win = browser();
  if (!win) return null;
  const match = LINK_PATTERN.exec(win.location.pathname);
  if (!match) return null;
  try {
    win.history.replaceState(null, '', '/');
  } catch {
    // Adresse laissée telle quelle : sans effet sur le code lu.
  }
  return match[1].toUpperCase();
}

let pending: string | null = readFromLocation();
if (pending) {
  try {
    storage()?.setItem(STORAGE_KEY, pending);
  } catch {
    // Stockage refusé (navigation privée) : le code reste en mémoire pour cet onglet.
  }
} else {
  try {
    pending = storage()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    pending = null;
  }
}

export function pendingReferralCode(): string | null {
  return pending;
}

export function clearPendingReferralCode(): void {
  pending = null;
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Rien à faire : la mémoire est déjà vidée.
  }
}
