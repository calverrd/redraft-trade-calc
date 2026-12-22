"""When build_stats.py builds a finished season again: python3 tests/proj/test_build_stats.py
(The script runs on import, so the rule is read out of its source.)"""
import ast, os
src = open(os.path.join(os.path.dirname(__file__), '..', '..', 'scripts', 'build_stats.py'), encoding='utf-8').read()
ns = {}
for n in ast.parse(src).body:
    if (isinstance(n, ast.Assign) and getattr(n.targets[0], 'id', '') == 'ROUTES_FROM') or (isinstance(n, ast.FunctionDef) and n.name == 'waits_for_routes'):
        exec(compile(ast.Module([n], []), 'build_stats.py', 'exec'), ns)
waits = ns['waits_for_routes']
assert waits({'final': True, 'missing': ['rt']}, 2026), 'finished, route counts not out yet: built again'
assert not waits({'final': True, 'missing': []}, 2026) and not waits({'final': True}, 2025), 'route counts in: frozen'
assert not waits({'final': True, 'missing': ['rt', 'snp']}, 2010), 'a season that never had route counts: frozen'
assert src.count('not waits_for_routes(old, y)') == 1, 'and the rule decides what is skipped'
print('PASS a finished season is built again until it has its route counts, then left alone')
