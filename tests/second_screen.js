// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const s = require('../tools/vlad-carplay-mirror/second_screen');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-')), f = (n, t) => { const p = path.join(dir, n); fs.writeFileSync(p, t); return p; };
const rel = f('rel', 'NAME="BMW MGU G_20w28.3-1-2 mgu-high"\n');
s.check({ library: f('lib', 'another build'), carplay: f('cp', 'x'), releases: [path.join(dir, 'none'), rel] }).then((r) => {
    assert.strictEqual(r.state, 'no');
    assert.strictEqual(r.build, 'G_20w28.3-1-2');
    assert(/^[0-9a-f]{64}$/.test(r.library) && /^[0-9a-f]{64}$/.test(r.carplay));
    return s.check({ library: path.join(dir, 'none'), carplay: path.join(dir, 'none'), releases: [] });
}).then((r) => {
    assert.deepStrictEqual(r, { state: 'unknown', library: 'ENOENT', carplay: 'ENOENT', build: '' });
    console.log('PASS: second-screen check: another build, missing files, the build name');
}).catch((e) => { console.error(e.stack); process.exitCode = 1; }).then(() => fs.rmSync(dir, { recursive: true, force: true }));
