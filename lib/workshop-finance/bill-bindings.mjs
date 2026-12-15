import { getVercelOidcTokenSync } from '@vercel/oidc';
import { Buffer } from 'node:buffer';

// This server module never accepts credential paths, token destinations or versions from a request.
const prefix = 'BILL_PRODUCTION_';
const providerPattern = /^\/\/iam\.googleapis\.com\/projects\/([1-9][0-9]*)\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/;
const numeric = /^[1-9][0-9]*$/;
const names = ['CLIENT_ID', 'CLIENT_SECRET'];
const metadata = ['GOOGLE_PROVIDER', 'GOOGLE_PROJECT_NUMBER', ...names.map(name => name + '_VERSION')];

function binding(env) {
  const live = env.BILL_ENVIRONMENT === 'production';
  if (!live && env.BILL_ENVIRONMENT !== 'sandbox') throw Error('Unknown environment');
  const key = live ? prefix : 'BILL_SANDBOX_';
  const id = env[key + 'ORGANIZATION_ID'];
  if (env[key + 'ACCESS'] !== 'Accounting data access' ||
      !/^008[a-zA-Z0-9]+$/.test(id ?? '') || env[key + 'VERIFIED_ORG_AND_SCOPE'] !== id ||
      env[key + 'NO_ADDED_COST_CONFIRMED'] !== 'yes') throw Error('Review required');

  const mode = env[prefix + 'CREDENTIAL_SOURCE'];
  if (mode === undefined && !metadata.some(name => Object.hasOwn(env, prefix + name))) {
    if (!names.every(name => Object.hasOwn(env, key + name))) throw Error('Missing credentials');
    return { id, key };
  }
  const provider = env[prefix + 'GOOGLE_PROVIDER'];
  const project = env[prefix + 'GOOGLE_PROJECT_NUMBER'];
  if (!live || mode !== 'google-secret-manager' || env.VERCEL_ENV !== 'production' ||
      !numeric.test(project ?? '') || providerPattern.exec(provider ?? '')?.[1] !== project ||
      provider === env.PBOS_GOOGLE_PROVIDER ||
      names.some(name => Object.hasOwn(env, prefix + name) || !numeric.test(env[prefix + name + '_VERSION'] ?? ''))) {
    throw Error('Review credential binding');
  }
  const paths = names.map(name =>
    'projects/' + project + '/secrets/' + prefix + name + '/versions/' + env[prefix + name + '_VERSION']);
  return { id, provider, paths };
}

// Configuration only. Do not obtain an identity, retrieve secrets or contact BILL here.
export function billConfiguration(env) {
  try {
    const config = binding(env);
    const read = env.BILL_ENVIRONMENT === 'production' && env.BILL_PRODUCTION_READBACK === 'enabled' &&
      env.BILL_PRODUCTION_USD_CONFIRMED === config.id;
    return { configured: true, read, write: read && env.BILL_PRODUCTION_CREATE_INVOICES === 'enabled' &&
      env.BILL_PRODUCTION_BANK_VERIFIED === config.id };
  } catch {
    return { configured: false, read: false, write: false };
  }
}

async function getJson(request, url, init) {
  const response = await request(url, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (response.status !== 200) throw Error();
  return response.json();
}

async function googleCredentials(config, request) {
  const subjectToken = getVercelOidcTokenSync();
  if (!subjectToken) throw Error();
  const token = await getJson(request, 'https://sts.googleapis.com/v1/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audience: config.provider, grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt', subjectToken
    })
  });
  if (token?.token_type !== 'Bearer' || typeof token.access_token !== 'string' || !/^\S+$/.test(token.access_token)) throw Error();
  const values = [];
  for (const path of config.paths) {
    const result = await getJson(request, 'https://secretmanager.googleapis.com/v1/' + path + ':access', {
      method: 'GET', headers: { Authorization: 'Bearer ' + token.access_token }
    });
    const encoded = result?.payload?.data;
    if (result?.name !== path || typeof encoded !== 'string' || !encoded) throw Error();
    const bytes = Buffer.from(encoded, 'base64');
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (bytes.toString('base64') !== encoded || !/^\S+$/.test(value)) throw Error();
    values.push(value);
  }
  return values;
}

export async function billCredentials(env, request) {
  const config = binding(env);
  let values;
  if (config.paths) {
    try {
      values = await googleCredentials(config, request);
    } catch {
      throw Error('BILL credential access unavailable');
    }
  } else {
    values = names.map(name => env[config.key + name]);
  }
  const [client, secret] = values;
  if (!client?.trim() || !secret?.trim()) throw Error('Missing credentials');
  return { id: config.id, client, secret };
}

export function canProbeBill(env) {
  return env.BILL_ENVIRONMENT === 'production' && env.VERCEL_ENV === 'production' &&
    env.BILL_PRODUCTION_CONNECTION_CHECK === 'enabled' && env.BILL_PRODUCTION_READBACK !== 'enabled' &&
    env.BILL_PRODUCTION_CREATE_INVOICES !== 'enabled' &&
    env.BILL_PRODUCTION_BANK_VERIFIED === env.BILL_PRODUCTION_ORGANIZATION_ID && billConfiguration(env).configured;
}
