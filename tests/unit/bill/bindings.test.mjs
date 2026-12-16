// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { getVercelOidcTokenSync } from '@vercel/oidc';
import { billConfiguration } from '../../../lib/workshop-finance/bill-bindings.mjs';
import { verifyConnection } from '../../../scripts/bill/verify-connection.mjs';
import { reconcile } from '../../../lib/workshop-finance/reconcile.mjs';

vi.mock('@vercel/oidc', () => ({getVercelOidcTokenSync:vi.fn()}));
beforeEach(() => { getVercelOidcTokenSync.mockReset().mockReturnValue('fixture-identity'); });

const id = '008fiction';
const provider = '//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/finance/providers/runtime';
const env = {
  VERCEL_ENV:'production', BILL_ENVIRONMENT:'production', BILL_PRODUCTION_ACCESS:'Accounting data access',
  BILL_PRODUCTION_NO_ADDED_COST_CONFIRMED:'yes', BILL_PRODUCTION_ORGANIZATION_ID:id,
  BILL_PRODUCTION_VERIFIED_ORG_AND_SCOPE:id, BILL_PRODUCTION_CREDENTIAL_SOURCE:'google-secret-manager',
  BILL_PRODUCTION_GOOGLE_PROJECT_NUMBER:'123456789', BILL_PRODUCTION_GOOGLE_PROVIDER:provider,
  BILL_PRODUCTION_CLIENT_ID_VERSION:'3', BILL_PRODUCTION_CLIENT_SECRET_VERSION:'7',
};
const clientPath = 'projects/123456789/secrets/BILL_PRODUCTION_CLIENT_ID/versions/3';
const secretPath = 'projects/123456789/secrets/BILL_PRODUCTION_CLIENT_SECRET/versions/7';
const secret = (name, value) => ({name, payload:{data:Buffer.from(value).toString('base64')}});
const google = {access_token:'google-fixture',token_type:'Bearer'};
const send = (...replies) => vi.fn(async () => Response.json(replies.shift()));

it('exchanges a runtime identity, reads only two pinned versions and keeps each credential on its own host', async () => {
  const request = send(google, secret(clientPath,'fixture-id'), secret(secretPath,'fixture-secret'),
    {token_type:'Bearer',access_token:'bill-fixture'}, {name:'Playbook Series Inc.',id,archived:false}, {results:[{private:true}]});
  expect(await verifyConnection(env, request)).toEqual({environment:'production',organizationMatched:true,invoiceRead:true});
  const calls = request.mock.calls;
  expect(calls.map(([url])=>url)).toEqual([
    'https://sts.googleapis.com/v1/token',
    'https://secretmanager.googleapis.com/v1/'+clientPath+':access',
    'https://secretmanager.googleapis.com/v1/'+secretPath+':access',
    'https://auth.bill.com/authx/token',
    'https://gateway.prod.bill.com/connect/v3/organizations/'+id,
    'https://gateway.prod.bill.com/connect/v3/invoices?max=1'
  ]);
  for (const [, options] of calls) expect(options).toMatchObject({redirect:'error',cache:'no-store',signal:expect.anything()});
  expect(JSON.parse(calls[0][1].body)).toMatchObject({audience:provider,subjectToken:'fixture-identity'});
  for (const i of [1,2]) expect(calls[i][1]).toMatchObject({method:'GET',headers:{Authorization:'Bearer google-fixture'}});
  expect(Object.fromEntries(calls[3][1].body)).toEqual({grant_type:'client_credentials',client_id:'fixture-id',client_secret:'fixture-secret'});
  for (const i of [4,5]) expect(calls[i][1].headers.Authorization).toBe('Bearer bill-fixture');
});

it.each([
  {BILL_PRODUCTION_ACCESS:'Full access'}, {BILL_PRODUCTION_NO_ADDED_COST_CONFIRMED:'no'},
  {BILL_PRODUCTION_VERIFIED_ORG_AND_SCOPE:'008other'}, {VERCEL_ENV:'preview'}, {BILL_ENVIRONMENT:'sandbox'},
  {BILL_PRODUCTION_GOOGLE_PROJECT_NUMBER:'987'}, {BILL_PRODUCTION_GOOGLE_PROVIDER:provider+'/extra'},
  {PBOS_GOOGLE_PROVIDER:provider}, {BILL_PRODUCTION_CLIENT_ID_VERSION:'latest'}, {BILL_PRODUCTION_CLIENT_SECRET_VERSION:'0'},
  {BILL_PRODUCTION_CREDENTIAL_SOURCE:'automatic'}, {BILL_PRODUCTION_CREDENTIAL_SOURCE:undefined},
  {BILL_PRODUCTION_CLIENT_ID:'inline'}, {BILL_PRODUCTION_CLIENT_SECRET:'inline'}
])('rejects a mismatched or ambiguous binding before identity or secrets (%#)',async patch=>{
  const settings = {...env,...patch};
  const request = vi.fn();
  expect(billConfiguration(settings)).toEqual({configured:false,read:false,write:false});
  await expect(verifyConnection(settings,request)).rejects.toThrow();
  expect(getVercelOidcTokenSync).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('requires independent read, staff, bank and write checks before requesting identity', async()=>{
  const enabled = {...env,BILL_PRODUCTION_USD_CONFIRMED:id,BILL_PRODUCTION_READBACK:'enabled'};
  expect(billConfiguration(env)).toEqual({configured:true,read:false,write:false});
  expect(billConfiguration(enabled)).toMatchObject({read:true,write:false});
  const denied = vi.fn(async()=>{throw Error('denied')});
  const request = vi.fn();
  await expect(reconcile({action:'sync'},denied,enabled,request)).rejects.toThrow('denied');
  await expect(reconcile({action:'issue'},denied,{...enabled,BILL_PRODUCTION_CREATE_INVOICES:'enabled'},request)).rejects.toThrow();
  expect(denied).toHaveBeenCalledTimes(1);
  expect(getVercelOidcTokenSync).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('withholds partial credentials and private errors without falling back or calling BILL', async()=>{
  const valid = secret(clientPath,'fixture-id');
  for (const replies of [
    [{token_type:'Bearer',access_token:''}], [google,secret(secretPath,'wrong')],
    [google,valid,secret(secretPath,'trailing\n')], [google,valid,{name:secretPath,payload:{data:'!!!'}}],
  ]) {
    const request = send(...replies);
    await expect(verifyConnection(env,request)).rejects.toThrow(/^BILL credential access unavailable$/);
    expect(request).toHaveBeenCalledTimes(replies.length);
  }
  const fail = vi.fn(async()=>{throw Error('sensitive detail')});
  await expect(verifyConnection(env,fail)).rejects.toThrow(/^BILL credential access unavailable$/);
  getVercelOidcTokenSync.mockImplementation(()=>{throw Error('private provider details')});
  await expect(verifyConnection(env,fail)).rejects.toThrow(/^BILL credential access unavailable$/);
  expect(fail).toHaveBeenCalledTimes(1);
});
