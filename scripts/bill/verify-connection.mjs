import { pathToFileURL } from 'node:url';

// Operator-only. Configuration is an attestation, never proof of the actual app scope.
import {connectBill} from '../../lib/workshop-finance/bill.mjs';
export async function verifyConnection(env,request=fetch){
  const client=await connectBill(env,request);
  const page=await client.list();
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
