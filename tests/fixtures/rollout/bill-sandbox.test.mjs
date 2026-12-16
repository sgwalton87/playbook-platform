import { test } from 'vitest';

test('BILL sandbox scope, endpoint and credential safeguards with mock transport', async () => {
  await import('./bill-sandbox-check.mjs');
});
