"""Run via stdin from an isolated project. Independent of candidate test text."""
import ast
from fractions import Fraction
from itertools import count, islice
from pathlib import Path
import sys

import more_itertools as mi

case = sys.argv[1]
if case == 'key':
    assert mi.all_equal(('AB', 'ab', 'Ab'), key=str.lower) is True
    assert mi.all_equal([10, 2], key=str) is False
    assert mi.all_equal([], key=int) is True
    assert mi.all_equal([1]) is True and mi.all_equal([1, 2]) is False

    def items():
        yield 1
        yield 2
        raise AssertionError('read past first mismatch')

    assert mi.all_equal(items(), key=lambda x: x) is False
    module, name, param = 'recipes', 'all_equal', 'key'
elif case == 'derivative':
    f = mi.polynomial_derivative
    assert f([]) == [] and f([5]) == []
    assert f((2, 0, -5, 11)) == [6, 0, -5]
    assert f([Fraction(2, 3), Fraction(1, 3), 0]) == [Fraction(4, 3), Fraction(1, 3)]
    module, name, param = 'recipes', 'polynomial_derivative', None
elif case == 'extract':
    data, indices = count(10), count(0, 2)
    assert list(islice(mi.extract(data, indices, monotonic=True), 3)) == [10, 12, 14]
    assert next(data) == 15 and next(indices) == 6
    assert list(mi.extract('abcd', [1, 1, 3], monotonic=True)) == ['b','b','d']
    assert list(mi.extract('abcd', [3, 0, 3])) == ['d','a','d']
    for indices, exc in [([-1], ValueError), ([1, 0], ValueError), ([4], IndexError)]:
        try:
            list(mi.extract('abcd', indices, monotonic=True))
        except exc:
            pass
        else:
            raise AssertionError((indices, exc))
    try:
        list(mi.extract('a', [0], True))
    except TypeError:
        pass
    else:
        raise AssertionError('monotonic must be keyword-only')
    module, name, param = 'more', 'extract', 'monotonic'
else:
    raise ValueError(case)
print('behavior passed', flush=True)
decls = [n for n in ast.parse(Path('more_itertools', module+'.pyi').read_text()).body
         if isinstance(n, ast.FunctionDef) and n.name == name]
assert any(n.returns and (param is None or any(a.arg == param and a.annotation
           for a in (n.args.kwonlyargs if case == 'extract' else n.args.args + n.args.kwonlyargs))) for n in decls)
print('public stub passed', flush=True)
