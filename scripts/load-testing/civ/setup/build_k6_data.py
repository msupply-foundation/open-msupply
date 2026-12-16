"""Builds k6's data/accounts.json and data/stores.json from 09d/09e/10's CSVs.
Prints only counts: never patient codes. Usage: python3 -I build_k6_data.py <csv dir> <civ k6 dir>"""
import csv, json, os, sys
from collections import defaultdict
src, dst = sys.argv[1], sys.argv[2]
rd = lambda f: list(csv.DictReader(open(os.path.join(src, f))))

accounts = [{'username': r['username'], 'storeIds': r['store_ids'].split(';') if ';' in r['store_ids'] else r['store_ids'].split('|') if '|' in r['store_ids'] else [r['store_ids']]} for r in rd('k6-accounts.csv')]
json.dump(accounts, open(os.path.join(dst, 'data/accounts.json'), 'w'), indent=1)
print('accounts.json:', len(accounts), 'accounts')

names_ok = os.path.exists(os.path.join(src, 'k6-item-names.csv')) and os.path.exists(os.path.join(src, 'k6-patient-codes.csv'))
if not names_ok:
    print('stores.json: waiting for k6-item-names.csv and k6-patient-codes.csv'); sys.exit(0)

size = lambda n: 'small' if n <= 100 else 'medium' if n <= 600 else 'large' if n <= 1500 else 'huge'
item_name = {r['item_id']: r['name'] for r in rd('k6-item-names.csv') if r['name']}
pat_code = {r['patient_id']: r['code'] for r in rd('k6-patient-codes.csv') if r['code']}
items, pats, reqs, ios, stks = (defaultdict(list) for _ in range(5))
for r in sorted(rd('k6-items.csv'), key=lambda r: int(r['rank'])):
    if int(r['rank']) <= 20 and r['item_id'] in item_name:
        items[r['store_id']].append({'id': r['item_id'], 'name': item_name[r['item_id']]})
for r in sorted(rd('k6-patients.csv'), key=lambda r: int(r['rank'])):
    if int(r['rank']) <= 20 and r['patient_id'] in pat_code:
        pats[r['store_id']].append({'id': r['patient_id'], 'code': pat_code[r['patient_id']]})
per_class = defaultdict(int)
for r in sorted(rd('k6-requisitions.csv'), key=lambda r: r['created'], reverse=True):
    n = int(r['lines'])
    if r['has_shipment'] != 'f' or n == 0: continue
    if r['kind'] == 'customer_requisition':
        k = (r['store_id'], size(n))
        if per_class[k] < 10:
            per_class[k] += 1
            reqs[r['store_id']].append({'id': r['requisition_id'], 'lines': n, 'size': size(n)})
    elif r['kind'] == 'internal_order' and r['is_program'] == 't' and len(ios[r['store_id']]) < 10:
        ios[r['store_id']].append(r['requisition_id'])
for r in sorted(rd('k6-stocktakes.csv'), key=lambda r: r['created'], reverse=True):
    if int(r['lines']) > 0 and len(stks[r['store_id']]) < 10:
        stks[r['store_id']].append(r['stocktake_id'])

stores = []
for r in rd('k6-busy-stores.csv'):
    s = r['store_id']
    stores.append({'storeId': s, 'name': f"busy store {r['rank']} ({r['store_mode']})",
        'dispensary': bool(pats[s]), 'supplies': r['store_mode'] == 'STORE',
        'patients': pats[s], 'items': items[s], 'stocktakeIds': stks[s],
        'requisitions': reqs[s], 'internalOrderIds': ios[s]})
json.dump({'about': 'Built by setup/build_k6_data.py from 09d, 09e and 10. Gitignored: it holds patient codes.', 'stores': stores},
          open(os.path.join(dst, 'data/stores.json'), 'w'), indent=1)
c = lambda f: sum(1 for s in stores if s[f])
print(f"stores.json: {len(stores)} stores; dispensary {c('dispensary')}, supplies {c('supplies')}, items {c('items')}, "
      f"stocktakes {c('stocktakeIds')}, requisitions {c('requisitions')}, internal orders {c('internalOrderIds')}")
sz = defaultdict(int)
for s in stores:
    for q in s['requisitions']: sz[q['size']] += 1
print('requisitions by size:', dict(sz), '| item names missing:', sum(1 for r in rd('k6-items.csv') if int(r['rank'])<=20 and r['item_id'] not in item_name),
      '| patient codes missing:', sum(1 for r in rd('k6-patients.csv') if int(r['rank'])<=20 and r['patient_id'] not in pat_code))
