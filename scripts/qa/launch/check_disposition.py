"""Offline M09 triage. Call from the repository root with python -m.
Fingerprints only bind redacted material. Independent verification remains required.
"""
from datetime import date
import hashlib
import json
import re
import sys

from .provider_preflight import check, unique

STORES = ('database', 'auth', 'storage_versions', 'logs', 'recovery_copies')
HEX = re.compile('[0-9a-f]{64}')


def digest(value):
    raw = json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False)
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def exact(obj, keys):
    return type(obj) is dict and set(obj) == set(keys)


def day(value):
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError('Invalid date')
    return parsed


def evaluate(inventory, report, revision, project, case, as_of):
    # All identifiers are opaque digests of internal references, never learner data.
    if not HEX.fullmatch(project) or not HEX.fullmatch(case) or project == case:
        raise ValueError('Invalid scope')
    today = day(as_of)
    result = check(inventory, revision)
    gaps = []
    for kind in ('backups', 'processors'):
        item = report.get(kind)
        ref = inventory[kind]
        if not ref or not item or ref['sha256'] != digest(item):
            gaps.append(kind + '-missing-or-unbound')
            continue
        fields = ('scope', 'source', 'revision', 'project', 'case', 'issued', 'evidence', 'items')
        if (not exact(item, fields) or item['source'] != 'managed_provider'
                or item['scope'] != 'individual_record_active_project'
                or (item['revision'], item['project'], item['case']) != (revision, project, case)
                or not HEX.fullmatch(item['evidence']) or day(item['issued']) > today):
            gaps.append(kind + '-wrong-scope-or-date')
            continue
        rows = item['items']
        if kind == 'backups':
            if not exact(rows, STORES):
                gaps.append('incomplete-store-inventory')
                continue
            for store in STORES:
                row = rows[store]
                if not exact(row, ('state', 'expiry', 'restore_suppressed', 'denial_retested')):
                    gaps.append(store + '-incomplete')
                    continue
                if (row['state'] == 'never_copied' and row['expiry'] is None
                        and row['restore_suppressed'] is None and row['denial_retested'] is None):
                    continue
                if (row['state'] != 'disposed' or not row['expiry']
                        or day(row['expiry']) > day(item['issued'])
                        or row['restore_suppressed'] is not True or row['denial_retested'] is not True):
                    gaps.append(store + '-unresolved')
        else:
            if (not exact(rows, ('inventory', 'applicable', 'confirmed'))
                    or not HEX.fullmatch(rows['inventory']) or type(rows['applicable']) is not list
                    or type(rows['confirmed']) is not list
                    or not all(HEX.fullmatch(x) for x in rows['applicable'] + rows['confirmed'])
                    or len(set(rows['applicable'])) != len(rows['applicable'])
                    or sorted(rows['applicable']) != sorted(rows['confirmed'])):
                gaps.append('processor-coverage-unresolved')
    if not exact(report, ('backups', 'processors')):
        gaps.append('unexpected-or-missing-fields')
    if not gaps and report['backups']['evidence'] == report['processors']['evidence']:
        gaps.append('duplicate-evidence')
    result['missing_receipt_references'] = result.pop('missing_managed_evidence')
    result.update(disposition_gaps=gaps, independent_review_required=True,
                  disposition_verified=False, gate='HOLD')
    return result


if __name__ == '__main__':
    try:
        document = json.load(sys.stdin, object_pairs_hook=unique)
        if len(sys.argv) != 5 or not exact(document, ('inventory', 'report')):
            raise ValueError('Invalid input')
        output = evaluate(document['inventory'], document['report'], *sys.argv[1:])
    except (ValueError, AttributeError, TypeError, KeyError, RecursionError):
        sys.exit('Invalid redacted input. HOLD')
    print(json.dumps(output, indent=2))
    sys.exit(2)
