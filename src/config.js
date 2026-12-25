// Shared family leaderboard: one small JSON text stored on textdb.dev (free, no account).
// Anyone who has this address can read and change it: only first names and scores go there.
const LOCAL = ['localhost', '127.0.0.1'].includes(globalThis.location?.hostname);
export const BOARD_URL = LOCAL
  ? 'https://textdb.dev/api/data/op85-test-cb3d0ee6-df67-45df-a87d-973d9eb7ff58'   // tests never touch the family board
  : 'https://textdb.dev/api/data/op85-8f4acee5-4e77-4ac0-94fe-6b2fe7e8aa40';
