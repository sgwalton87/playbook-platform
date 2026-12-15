import { pathToFileURL } from 'node:url';

// Operator-only. Configuration is an attestation, never proof of the actual app scope.
export async function verifyConnection(env, request = fetch) {
  const live = env.BILL_ENVIRONMENT === 'production';
  if (!live && env.BILL_ENVIRONMENT !== 'sandbox') throw Error('Unknown environment');
  const prefix = live ? 'BILL_PRODUCTION_' : 'BILL_SANDBOX_';
  const read = key => env[prefix + key];
  const id = read('ORGANIZATION_ID');
  if (read('ACCESS') !== 'Accounting data access' ||
      !/^008[a-zA-Z0-9]+$/.test(id ?? '') ||
      read('VERIFIED_ORG_AND_SCOPE') !== id ||
      read('NO_ADDED_COST_CONFIRMED') !== 'yes') throw Error('Review required');
  const client = read('CLIENT_ID');
  const secret = read('CLIENT_SECRET');
  if (!client?.trim() || !secret?.trim()) throw Error('Missing credentials');
  const auth = live ? 'https://auth.bill.com' : 'https://auth.stage.bill.com';
  const api = live ? 'https://gateway.prod.bill.com' : 'https://gateway.stage.bill.com';
  async function json(url, options) {
    try {
      const response = await request(url, {
        ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000)
      });
      if (response.status !== 200) throw Error();
      return await response.json();
    } catch {
      throw Error('BILL request failed');
    }
  }
  const token = await json(auth + '/authx/token', {
    method: 'POST',
    body: new URLSearchParams({grant_type:'client_credentials', client_id:client, client_secret:secret})
  });
  if (token?.token_type !== 'Bearer' || !/^\S+$/.test(token.access_token ?? '') ||
      typeof token.access_token !== 'string') throw Error('Invalid token response');
  const get = path => json(api + '/connect/v3/' + path, {
    method:'GET', headers:{Authorization:'Bearer ' + token.access_token}
  });
  const org = await get('organizations/' + id);
  if (org?.id !== id || org.archived !== false ||
      !/^Playbook Series Inc\.?$/i.test(org.name ?? '')) throw Error('Organization mismatch');
  const page = await get('invoices?max=1');
  if (!Array.isArray(page?.results)) throw Error('Invoice read unconfirmed');
  return {environment:env.BILL_ENVIRONMENT, organizationMatched:true, invoiceRead:true};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await verifyConnection(process.env));
  } catch {
    console.error('BILL verification failed. Check approval, environment and API access.');
    process.exitCode = 1;
  }
}
