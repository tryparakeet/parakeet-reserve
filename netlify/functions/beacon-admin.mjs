// GET /admin/app: beacon.mjs's handler at its second address. It's a function of its own because beacon.mjs has a limit, and
// a function with a limit has one path (parakeet-app's docs/SITE-22-THE-HUNTS-FIXES.md §7). Any request here is a read and
// needs ADMIN_KEY, so nothing can be stored through it.

import { createHandler } from './beacon.mjs';

export default createHandler();

export const config = { path: '/admin/app' };
