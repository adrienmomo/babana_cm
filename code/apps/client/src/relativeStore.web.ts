// Aucun stockage de coordonnées en clair dans le navigateur.
export async function loadRelatives(): Promise<null> { return null; }
export async function storeRelatives(): Promise<void> { throw new Error('Native storage only'); }
