export async function connectBill(env, request = fetch) {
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
      if (response.status !== 200 && !(options.method==='POST' && url.endsWith('/invoices') && response.status===201)) throw Error();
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
  const apiRoot=api+'/connect/v3/';
  const get = path => json(apiRoot+path, {
    method:'GET', headers:{Authorization:'Bearer ' + token.access_token}
  });
  const org = await get('organizations/' + id);
  if (org?.id !== id || org.archived !== false ||
      !/^Playbook Series Inc\.?$/i.test(org.name ?? '')) throw Error('Organization mismatch');
  return {
    id,
    list:()=>get('invoices?max=1'),
    invoice:(key)=>{
      if(!/^00e[a-zA-Z0-9]+$/.test(key))throw Error('Invalid invoice ID');
      return get('invoices/'+key)
    },
    create:(body)=>{
      if(read('CREATE_INVOICES')!=='enabled'||read('BANK_VERIFIED')!==id||body?.processingOptions?.sendEmail!==false)
        throw Error('Invoice creation disabled');
      return json(apiRoot+'invoices',{method:'POST',headers:{Authorization:'Bearer '+token.access_token,
        'Content-Type':'application/json'},body:JSON.stringify(body)})
    }
  };
}
