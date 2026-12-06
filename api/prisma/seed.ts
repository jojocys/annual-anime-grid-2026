/**
 * `npm run prisma:seed` — kept for existing ops tooling (README, auto-update.sh).
 *
 * Delegates to the Bangumi catalog sync (src/cli/sync-catalog.ts). It only upserts;
 * it never wipes catalog tables, so user records / reviews / comments are safe.
 * Extra flags pass through, e.g. `npm run prisma:seed -- --calendar`.
 */
import { existsSync } from 'fs';
import { join } from 'path';

// Source when available (local dev via tsx); compiled build inside the production image.
const source = join(__dirname, '../src/cli/sync-catalog.ts');
require(existsSync(source) ? source : join(__dirname, '../dist/cli/sync-catalog.js'));
