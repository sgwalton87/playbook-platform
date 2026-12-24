"""Read-only T01/M01 historical evidence check. No dispatch, registry write or gate credit."""
from hashlib import sha256
from io import BytesIO
import json
import sys
from zipfile import ZipFile

BASE = '385b165067e7f8837c6ea23b38ca31b3d21a18b3'
ARCHIVE = 'f2efd6ad1846f2980f808ad802abdaf10eb1cbbe7d3c0cf76e7d14a430cb8ee0'
REQUIRED = ('login', 'logout', 'return-login', 'recovery-mail', 'recovery-expiry',
            'recovery-other-browser', 'recovery-update', 'session-timeout')


def summarize(report):
    if (report.get('commit') != BASE or report.get('environment') != 'disposable-localhost'
            or report.get('schema') != 'pbos.trusted-local-scholar.v1'):
        raise ValueError('wrong receipt scope')
    states = {k: v.get('status') for k, v in report['steps'].items()}
    if any(states.get(key) != 'PASS' for key in REQUIRED):
        raise ValueError('incomplete recovery evidence')
    if (len(states) != 17 or states.get('activation') != 'BLOCKED'
            or list(states.values()).count('PASS') != 16 or report.get('roleCertified') is not False):
        raise ValueError('unexpected historical receipt')
    return dict(source=BASE, artifact=17541216891, passed=16, blocked=['activation'],
                localChecks=REQUIRED, providerSessionRemoval='unproven', gate='HOLD')


def audit(raw):
    if sha256(raw).hexdigest() != ARCHIVE:
        raise ValueError('archive mismatch')
    with ZipFile(BytesIO(raw)) as z:
        evidence, = [n for n in z.namelist() if n.split('/')[-1] == 'evidence.json']
        return summarize(json.loads(z.read(evidence)))


if __name__ == '__main__':
    print(json.dumps(audit(sys.stdin.buffer.read())))
