import {billConfiguration} from '../../lib/workshop-finance/bill-bindings.mjs';
import { pathToFileURL } from 'node:url';

// Operator-only. Configuration is an attestation, never proof of the actual app scope.
import {verifyConnection} from '../../lib/workshop-finance/bill.mjs';
export {verifyConnection};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length === 3 && process.argv[2] === '--check-config') {
      const status = billConfiguration(process.env);
      console.log({ configurationOnly:true, ...status });
      if (!status.configured) process.exitCode = 1;
    } else if (process.argv.length === 2) {
      console.log(await verifyConnection(process.env));
    } else {
      throw Error('Unknown arguments');
    }
  } catch {
    console.error('BILL verification failed. Check approval, environment and API access.');
    process.exitCode = 1;
  }
}
