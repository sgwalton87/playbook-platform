"""Failure-only comparison of disposable catalog fingerprints. No raw SQL output."""
from collections import Counter
from pathlib import Path
import re
import sys

TAGS = set("role membership extension database_acl schema relation column_definition "
           "constraint index trigger view_definition routine_definition column_acl routine "
           "type policy default_acl".split())


def projection():
    source = Path(__file__).with_name("record-relationship-ownership.sql").read_text()
    prefix, marker, end = source.rpartition("\nselect encode(sha256(")
    if not marker or not end.strip().endswith("from facts;"):
        raise ValueError("Unexpected catalog projection")
    # Hash stable object identifiers separately so changed definitions pair up.
    return prefix + """
select tag,
  encode(sha256(convert_to((case
    when tag='policy' then jsonb_build_array(v->'schemaname',v->'tablename',v->'policyname')
    when tag='database_acl' then '[]'::jsonb
    when tag in ('schema','extension','role') then jsonb_build_array(v->0)
    when tag in ('column_definition','column_acl','constraint','trigger','routine_definition',
                 'routine','default_acl','membership') then jsonb_build_array(v->0,v->1,v->2)
    else jsonb_build_array(v->0,v->1)
  end)::text,'UTF8')),'hex'),
  encode(sha256(convert_to(value,'UTF8')),'hex')
from (select tag,value,value::jsonb v from facts) rows_to_compare;
"""


def parse(lines):
    facts = Counter()
    for line in lines:
        parts = line.rstrip("\n").split("|")
        if len(parts) != 3 or parts[0] not in TAGS or not all(
                re.fullmatch("[0-9a-f]{64}", part) for part in parts[1:]):
            raise ValueError("Invalid catalog fingerprint")
        facts[tuple(parts)] += 1
    if not facts:
        raise ValueError("Empty catalog fingerprints")
    return facts


def report(a, b):
    for side, rows in (("source", a-b), ("target", b-a)):
        print(f"T03 catalog {side} differences={sum(rows.values())}")
        for (tag, key, value), count in sorted(rows.items())[:30]:
            print(f"T03 catalog {side} {tag} key={key} digest={value} count={count}")


if __name__ == "__main__":
    if len(sys.argv) == 1:
        print(projection())
    else:
        with open(sys.argv[1]) as source, open(sys.argv[2]) as target:
            report(parse(source), parse(target))
