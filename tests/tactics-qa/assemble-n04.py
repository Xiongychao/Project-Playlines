from collections import Counter
from datetime import datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urljoin
from urllib.request import urlopen


root = Path(__file__).resolve().parents[2]
run = Path(os.environ['PLAYLINES_QA_OUT']).resolve()
base = os.getenv('PLAYLINES_URL', 'http://127.0.0.1:4391/')
baseline_snapshot = run / 'baseline-integrity.json'
new_input = root / 'docs/Playlines 新建个人战术测试用例 v1.0.json'
play_input = root / 'docs/Playlines 战术播放与演示测试用例 v1.1.json'
spec = root / 'docs/Playlines N04 缺陷确认与修复研发执行 Spec v1.0.md'


def read(path):
    return json.loads(path.read_text())


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def write(name, value):
    (run / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def serve(path):
    with urlopen(urljoin(base, path)) as response:
        return response.read()


def key(row):
    case = row['caseId']
    return case, row['variant'], row['environmentId'], tuple(row['fixtureSet']), row['checkpointId'].removeprefix(case + '.')


play_suite = read(play_input)
new_cases = read(new_input)['cases']
play_cases = play_suite['cases']
cases = {case['id']: case for case in new_cases + play_cases}
assert len(cases) == 18
steps = sum(len(case['steps']) for case in cases.values())
checkpoints = sum(len(case['expectedResults']) for case in cases.values())
assert (steps, checkpoints) == (66, 86)

shards = ['new-results.json', 'play-results.json', 'show-chromium-results.json', 'show-ios-results.json', 'ui-results.json']
observed = {}
for name in shards:
    data = read(run / name)
    for row in data if isinstance(data, list) else data['results']:
        row_key = key(row)
        assert row_key not in observed, ('duplicate', row_key)
        observed[row_key] = row

expected = {}
for case in new_cases:
    variant, = {row[1] for row in observed if row[0] == case['id']}
    env = 'P' if case['testData'].get('touch') else 'D'
    fixture = 'N' + case['id'][-2:]
    for check in case['expectedResults']:
        expected[(case['id'], variant, env, (fixture,), check['id'])] = check
for case in play_cases:
    for variant in case['runs']:
        for env in variant['environmentIds']:
            for fixtures in variant['fixtureSets']:
                for check in case['expectedResults']:
                    expected[(case['id'], variant['id'], env, tuple(fixtures), check['id'])] = check
assert len(expected) == 252
assert len({row[:-1] for row in expected}) == 59
assert expected.keys() == observed.keys(), {'missing': list(expected.keys() - observed.keys()),
                                          'extra': list(observed.keys() - expected.keys())}

rows = []
evidence = set()
required = ['steps', 'viewport', 'browser', 'input', 'samples', 'expected', 'actual', 'status', 'evidence']
for row_key, check in expected.items():
    row = observed[row_key]
    assert all(row.get(name) not in (None, '', [], {}) for name in required), row_key
    assert row['status'] in ('PASS', 'FAIL', 'BLOCKED'), row_key
    if row['status'] == 'FAIL':
        assert row.get('reproduction'), row_key
    if row['status'] == 'BLOCKED':
        assert row.get('blockedReason'), row_key
    for path in row['evidence']:
        file = (run / path).resolve()
        assert file.is_relative_to(run) and file.is_file() and file.stat().st_size, (row_key, path)
        evidence.add(path)
    row['specExpected'] = check.get('assertion', check)
    row['expectedEvidence'] = check.get('evidence')
    row['priority'] = cases[row_key[0]]['priority']
    row['requirementRefs'] = cases[row_key[0]]['requirementRefs']
    rows.append(row)

worker = serve('sw.js')
build_id = re.search(rb"const cacheName = cachePrefix \+ '([a-f0-9]+)'", worker)[1].decode()
worker_digest = sha256(worker).hexdigest()
branch = subprocess.check_output(['git', 'branch', '--show-current'], cwd=root, text=True).strip()
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
assert branch == 'dev'
serve_player = serve('player.js')
assert serve_player == subprocess.check_output(['git', 'show', f'{commit}:web/player.js'], cwd=root)
new_summary = read(run / 'new-summary.json')
play_summary = read(run / 'play-summary.json')
assert new_summary['build'] == play_summary['build'] == build_id
assert new_summary['inputHash'] == digest(new_input)
assert play_summary['metadata']['sha256'] == digest(play_input)
legacy = read(run / 'legacy-n04/results.json')
assert legacy['buildId'] == build_id and legacy['workerSha256'] == worker_digest
assert (run / 'show/ios-candidate-sw.js').read_bytes() == worker

# The distributed register is appended as JSON to the served teaching bundle.
register = re.search(rb'const \{ plays, \.\.\.catalog \} = (\{.*\});\n  window\.PL\.teaching', serve('match.js'))[1]
catalog = json.loads(register)
plays = catalog.pop('plays')
manifest_path = root / 'content/competition/import-manifest.json'
manifest = read(manifest_path)
assert [play['id'] for play in plays] == manifest['caseIds']
catalog['manifestId'] = manifest['id']
catalog['samples'] = [
    {'id': play['id'], 'title': play['title'], 'frameIds': [frame['id'] for frame in play['frames']]}
    for play in plays if play['id'] in ('wnba-inbound-lane-jump', 'fiba-france-hedge-recover-block')
]
write('catalog.json', catalog)

baseline = read(baseline_snapshot)
old = (root / baseline['originalArchive']).resolve()
assert old != run
old_files = {str(file.relative_to(old)) for file in old.rglob('*') if file.is_file()}
assert old_files == set(baseline['files'])
for path, snapshot in baseline['files'].items():
    assert (old / path).stat().st_size == snapshot['bytes'] and digest(old / path) == snapshot['sha256'], path
original_results = read(old / 'results.json')
original_failures = [row for row in original_results['results'] if row['status'] == 'FAIL']
assert len(original_failures) == 4
repairs = [{'original': row, 'retest': observed[key(row)]} for row in original_failures]
assert legacy['originalSha256'] == digest(old / 'new/N04-formal.json')
for pair in repairs:
    if pair['original']['caseId'] == 'NEW-04':
        pair['originalFixtureRetest'] = legacy

works = []
for number in range(1, 7):
    alias = f'N{number:02}'
    path = run / 'new' / f'{alias}-formal.json'
    work = read(path)['formal']
    works.append({'alias': alias, 'id': work['id'], 'title': work['title'], 'court': work['court'],
                  'direction': work['direction'], 'file': str(path.relative_to(run)), 'sha256': digest(path),
                  'frames': [frame['id'] for frame in work['frames']]})

counts = Counter(row['status'] for row in rows)
pass_by_case = {case: Counter(row['status'] for row in rows if row['caseId'] == case) for case in cases}
summary = {
    'runId': run.name, 'generatedAt': datetime.now().astimezone().isoformat(timespec='seconds'),
    'candidate': {'branch': branch, 'commit': commit, 'buildId': build_id, 'url': base,
                  'servedWorkerSha256': worker_digest, 'servedPlayerSha256': sha256(serve_player).hexdigest(),
                  'catalog': catalog},
    'sources': {str(path.relative_to(root)): digest(path) for path in (new_input, play_input, spec)},
    'counts': {'cases': len(cases), 'steps': steps, 'checkpoints': checkpoints,
               'combinations': len({row[:-1] for row in expected}), 'results': len(rows),
               'statuses': {status: counts[status] for status in ('PASS', 'FAIL', 'BLOCKED')},
               'evidenceFiles': len(evidence), 'evidenceReferences': sum(len(row['evidence']) for row in rows),
               'baselineFilesVerified': len(old_files)},
    'repairConclusion': 'PASS' if legacy['status'] == 'PASS' and all(
        pair['retest']['status'] == 'PASS' for pair in repairs) else 'NOT_ACCEPTED',
    'matrixConclusion': 'PASS' if counts['PASS'] == 252 else 'NOT_ACCEPTED',
    'perCase': pass_by_case, 'formalWorks': works,
}
write('summary.json', summary)
write('results.json', {**summary, 'results': rows})
write('four-retests.json', {'buildId': build_id, 'commit': commit, 'results': repairs})
print(json.dumps(summary['counts'], ensure_ascii=False))
if summary['matrixConclusion'] != 'PASS' or summary['repairConclusion'] != 'PASS':
    raise SystemExit(1)
