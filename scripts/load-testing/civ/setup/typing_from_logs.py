"""Builds ../typing.json, how CIV's people type into the item picker and the patient search, from
central's anonymised server logs (typed text is hashed there, its length kept).

Usage: python3 -I typing_from_logs.py <anonymised log dir> [<out file>]
Prints only totals and fitted figures: never a search's text, a store or a time.

The logs (14 Sep - 8 Dec 2026, central on 3.3.x) are the Solid front end's: both searches waited
300 ms after the last key (createPaginatedSearch's default), and the gaps between a store's searches
show it, none being shorter than about 0.3 s. So a gap between keys shorter than 300 ms leaves no
search of its own: the keys typed in it arrive together. The gap model below is fitted to what does
show (how many letters each search adds, the time between searches, the first search's length) by
simulating people typing through the same 300 ms wait.

A typing run is one store's searches of one kind with under 10 s between them; a search with less
than 2 characters that doesn't lengthen the last one starts a new run.
"""
import collections, csv, datetime as dt, glob, gzip, json, math, os, random, re, sys

LOGGED_WAIT = 0.300
RUN_BREAK = 10.0
MAX_LENGTH = 30  # a few searches hold hundreds of characters (pasted text): counted as this long
PASTED_FIRST = 6  # a patient run whose first search already has this many characters was pasted or scanned

line_re = re.compile(r'^(\S+ \S+) .*\[QueryID: (\d+)\] query: (\w+) +- variables: (.*)$')
item_re = re.compile(r'"codeOrName": \{"like": "<str#[0-9a-f]+:(\d+)>"\}')
patient_re = re.compile(r'"identifier": "<str#[0-9a-f]+:(\d+)>"')
store_re = re.compile(r'"storeId": "([0-9A-Fa-f]+)"')


def read_logs(folder):
    seen, by_key = set(), collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(folder, '*'))):
        with (gzip.open if path.endswith('.gz') else open)(path, 'rt', errors='replace') as fh:
            for line in fh:
                if 'query: items' not in line and 'query: patientSearch' not in line:
                    continue
                m = line_re.match(line)
                if not m:
                    continue
                ts, qid, name, v = m.groups()
                if name == 'items':
                    if '"offset": 0' not in v:  # a next page is scrolling, not typing
                        continue
                    length, kind = item_re.search(v), 'item'
                elif name == 'patientSearch':
                    length, kind = patient_re.search(v), 'patient'
                else:
                    continue
                store = store_re.search(v)
                if not length or not store or (ts, qid) in seen:
                    continue
                seen.add((ts, qid))
                t = dt.datetime.strptime(ts[:26], '%Y-%m-%d %H:%M:%S.%f').timestamp()
                by_key[(kind, store.group(1))].append((t, int(length.group(1))))
    return by_key


def runs_of(seq):
    run = []
    for t, n in sorted(seq):
        if run and (t - run[-1][0] > RUN_BREAK or (n <= run[-1][1] and n < 2)):
            yield run
            run = []
        run.append((t, n))
    if run:
        yield run


def quantiles(xs, ps=(0.1, 0.25, 0.5, 0.75, 0.9)):
    xs = sorted(xs)
    return [xs[int(p * (len(xs) - 1))] for p in ps]


def shape(runs):
    """What the logs show of a set of runs: first search's length, letters added per search, the
    time between searches by letters added, and searches per run."""
    first, added, gaps = collections.Counter(), collections.Counter(), collections.defaultdict(list)
    for r in runs:
        first[min(r[0][1], 4)] += 1
        for (t0, n0), (t1, n1) in zip(r, r[1:]):
            if n1 > n0:
                added[min(n1 - n0, 4)] += 1
                gaps[min(n1 - n0, 3)].append(t1 - t0)
    nf, na = sum(first.values()), sum(added.values())
    return ({k: first[k] / nf for k in (1, 2, 3, 4)}, {k: added[k] / na for k in (1, 2, 3, 4)},
            {k: quantiles(gaps[k]) for k in (1, 2, 3) if len(gaps[k]) > 20}, sum(map(len, runs)) / len(runs))


def distance(a, b):
    d = sum((a[0][k] - b[0][k]) ** 2 for k in a[0]) + sum((a[1][k] - b[1][k]) ** 2 for k in a[1])
    for k in a[2]:
        if k in b[2]:
            d += 0.02 * sum((math.log(x) - math.log(y)) ** 2 for x, y in zip(a[2][k], b[2][k]))
    # Searches per run, what the load depends on most.
    return d + 0.5 * math.log(a[3] / b[3]) ** 2


def key_gaps(rng, n, median, spread, pace_spread):
    """lib/typing.js draws the same way: one pace per run, then each gap around it."""
    pace = math.log(median) + pace_spread * rng.gauss(0, 1)
    return [math.exp(pace + spread * rng.gauss(0, 1)) for _ in range(n)]


def simulate(lengths, model, wait, count, rng):
    runs = []
    for _ in range(count):
        n = rng.choice(lengths)
        gaps = key_gaps(rng, n - 1, *model) + [math.inf]
        t, run = 0.0, []
        for i, g in enumerate(gaps, 1):
            if g >= wait:
                run.append((t + wait, i))
            t += g if i < n else 0
        runs.append(run)
    return runs


def searches_per_run(lengths, model, wait, count=40000, seed=3):
    rng = random.Random(seed)
    return sum(1 + sum(g >= wait for g in key_gaps(rng, n - 1, *model)) for n in (rng.choice(lengths) for _ in range(count))) / count


def fit(runs, lengths):
    seen = shape(runs)
    rng, best = random.Random(1), None
    for median in [x / 100 for x in range(25, 61, 5)]:
        for spread in [x / 10 for x in range(6, 14)]:
            for pace_spread in (0.2, 0.3, 0.4, 0.5, 0.6):
                d = distance(seen, shape(simulate(lengths, (median, spread, pace_spread), LOGGED_WAIT, 10000, rng)))
                if best is None or d < best[0]:
                    best = (d, (median, spread, pace_spread))
    return best[1]


def replay_kept(runs, wait):
    """Share of the logged searches a longer wait would still send, read straight from the logs (no
    model): a search is kept if the next one came at least `wait` later. Where the next search added
    k letters, the k-1 keys between came under 300 ms apart, so the gap after this search's key is
    between (time to the next search) - (k-1) x 300 ms and that time: two bounds."""
    total = low = high = 0
    for r in runs:
        total += len(r)
        low += 1
        high += 1  # a run's last search is always sent
        for (t0, n0), (t1, n1) in zip(r, r[1:]):
            k = max(n1 - n0, 1)
            high += (t1 - t0) >= wait
            low += (t1 - t0) - (k - 1) * LOGGED_WAIT >= wait
    return [round(low / total, 3), round(high / total, 3)]


def share(lengths):
    c = collections.Counter(lengths)
    return [[n, round(c[n] / len(lengths), 4)] for n in sorted(c)]


def main():
    folder = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'typing.json')
    by_key = read_logs(folder)
    result = {
        'about': 'How CIV people type into the item picker and the patient search, from central\'s anonymised logs. '
                 'Built by setup/typing_from_logs.py; lib/typing.js uses it. Gaps between keys are lognormal: '
                 'each typing run draws a pace (median x e^(paceSpread x N(0,1))), then each gap is pace x e^(spread x N(0,1)).',
        'logs': 'central server log, 14 Sep - 8 Dec 2026, 3.3.x Solid front end: items (codeOrName, first page) and patientSearch (identifier)',
        'loggedWaitMs': int(LOGGED_WAIT * 1000),
    }
    for kind in ('item', 'patient'):
        runs = [r for (k, _s), seq in by_key.items() if k == kind for r in runs_of(seq)]
        searches = sum(map(len, runs))
        entry = {}
        if kind == 'patient':
            typed = [r for r in runs if r[0][1] < PASTED_FIRST]
            entry['pastedShare'] = round(1 - len(typed) / len(runs), 3)
            entry['pastedNote'] = f'runs whose first search already has {PASTED_FIRST}+ characters: pasted or scanned, one search'
        else:
            typed = runs
        lengths = [min(r[-1][1], MAX_LENGTH) for r in typed]
        median, spread, pace_spread = fit(typed, lengths)
        model = (median, spread, pace_spread)
        entry.update({
            'keyGap': {'medianMs': int(median * 1000), 'spread': spread, 'paceSpread': pace_spread},
            'typedLength': share(lengths),
            'check': {
                'runs': len(runs),
                'searches': searches,
                'typedRunSearchesLogged': round(sum(map(len, typed)) / len(typed), 2),
                'typedRunSearchesModel': {str(w): round(searches_per_run(lengths, model, w / 1000), 2) for w in (300, 400)},
                'keptAt400Replay': replay_kept(typed, 0.4),
            },
        })
        result[kind] = entry
        c = entry['check']
        print(f"{kind}: {c['runs']} runs, {c['searches']} searches; gap median {entry['keyGap']['medianMs']} ms, "
              f"spread {spread}, pace spread {pace_spread}; typed run searches logged {c['typedRunSearchesLogged']}, "
              f"model {c['typedRunSearchesModel']}; kept at 400 ms by replay {c['keptAt400Replay']}" + (f"; pasted {entry['pastedShare']:.0%}" if kind == 'patient' else ''))
    with open(out, 'w') as fh:
        json.dump(result, fh, indent=1)
        fh.write('\n')
    print('wrote', os.path.normpath(out))


if __name__ == '__main__':
    main()
