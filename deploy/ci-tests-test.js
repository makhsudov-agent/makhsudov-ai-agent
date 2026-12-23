const assert = require('assert');
const { parse, gist, annotation, run } = require('./ci-tests');

assert.deepStrictEqual(parse('  node a.js \r\n\n# izoh\n python -m x\n'), ['node a.js', 'python -m x']);
assert.strictEqual(annotation('a:b,c', 1, '50%\nxato'), '::error title=a%3Ab%2Cc::chiqish kodi 1%0A50%25%0Axato');
const py = `...F.\n${'='.repeat(70)}\nFAIL: test_x (a.B)\nAssertionError: 1 != 2\n` + 'shovqin\n'.repeat(900);
assert(gist(py).startsWith('=====') && gist(py).includes('AssertionError: 1 != 2'));

// O'rtadagi xato ham, ishga tushmagan buyruq ham yo'qolmaydi, qolganlari baribir yuradi
const seen = [], lines = [];
const exec = (bin, args) => { seen.push([bin, ...args].join(' ')); return bin === 'bad' ? { status: 1, stdout: 'sabab' } : bin === 'yoq' ? { status: null, error: new Error('ENOENT') } : { status: 0, stdout: '' }; };
assert.deepStrictEqual(run(['bad 1', 'yoq', 'ok 2'], { exec, log: (s) => lines.push(s) }), ['bad 1', 'yoq']);
assert.deepStrictEqual(seen, ['bad 1', 'yoq', 'ok 2']);
assert(lines.some((s) => s.startsWith('::error title=bad 1::') && s.includes('sabab')));
assert.deepStrictEqual(run([`${process.execPath.includes(' ') ? 'node' : process.execPath} -e process.exit(3)`], { log() {} }).length, 1);
console.log('ci-tests: OK');
