// SPDX-License-Identifier: MIT
'use strict';
/* Both apps against the real cluster-render service, on a computer: this mirror as its own process (the screen capture replaced by drawn
 * frames) and Neskuchno's real engine with HORIZON's map window. The display under the service is its own fake one (test/host_service.cpp),
 * so this shows the messages and the decisions, not a picture and not the car.
 * The service must say it is an iDrive 7: build host_service with sc.backend = "id7" (Neskuchno rightly refuses "host").
 *   HOST_SERVICE=/path/host_service NESKUCHNO_PATH=/path/neskuchno node tests/joint.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn } = require('child_process');
const NSK = process.env.NESKUCHNO_PATH, SERVICE = process.env.HOST_SERVICE;
if (!NSK || !SERVICE) { console.log('SKIP: joint test needs HOST_SERVICE and NESKUCHNO_PATH'); process.exit(0); }
const H = require(path.join(NSK, 'test/helpers'));
const Engine = require(path.join(NSK, 'shared/nsk_engine'));
const { make } = require('./frames');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'j-'));
const at = (n) => path.join(dir, n);
const kids = [];
function start(cmd, args) {
    const k = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    k.out = '';
    [k.stdout, k.stderr].forEach((s) => s.on('data', (d) => { k.out += d; }));
    kids.push(k);
    return k;
}
async function until(fn, ms, what) {
    const t = Date.now();
    while (!fn()) { if (Date.now() - t > ms) throw new Error('not within ' + ms + ' ms: ' + what); await sleep(20); }
    return Date.now() - t;
}
async function run() {
    // what the centre screen shows: the file `kind` names it; a Dashboard's map moves from one capture to the next
    const show = (kind) => { fs.writeFileSync(at('kind.tmp'), kind); fs.renameSync(at('kind.tmp'), at('kind')); };
    for (const kind of ['dashboard', 'spotify', 'waze', 'launcher']) for (let n = 0; n < 4; n++) {
        const img = make(kind, 'red', 'dark', 1920, 720);
        if (kind === 'dashboard') for (let y = 200; y < 300; y++) for (let x = 400 + n * 60; x < 440 + n * 60; x++) img.data[(y * 1920 + x) * 4 + 1] = 240;
        fs.writeFileSync(at(kind + n), img.data);
    }
    fs.writeFileSync(at('grab'), '#!/bin/sh\ncd "' + dir + '"\nn=$(( ($(cat n 2>/dev/null || echo 0) + 1) % 4 ))\necho $n > n\ncp "$(cat kind)$n" "$5"\n', { mode: 0o755 });
    show('dashboard');

    const service = start(SERVICE, [at('r')]);
    await until(() => /ready/.test(service.out), 3000, 'the service');
    const mirror = start(process.execPath, [path.join(__dirname, '../tools/vlad-carplay-mirror/carplay-map-cluster.js'), '--socket', at('r'),
        '--ctl-sock', at('c'), '--cap-tool', at('grab'), '--tmp', at('cap'), '--fps', '6']);
    await until(() => fs.existsSync(at('c')), 3000, 'the mirror');
    let st = {};
    const ctl = net.connect(at('c'));
    ctl.on('data', (d) => { String(d).trim().split('\n').forEach((l) => { st = JSON.parse(l); }); });

    const log = H.makeLog(), sig = H.makeSignals();
    const settings = H.makeSettings({ modeSource: 'manual', manualMode: 'HORIZON', mapWindow: true });
    const eng = new Engine({ log: log, settings: settings, signals: sig, spec: { id: 'neskuchno', config: {} } }, { socketPath: at('r') });
    let text = '';
    const feed = setInterval(() => { sig.speed(50); sig.rpm(1800); ctl.write('{"cmd":"status"}\n'); if (eng.cr) eng.cr.once('status', (t) => { text = t; }); }, 200);
    await eng.start();
    sig.condition('FAHREN'); sig.speed(0); sig.rpm(0); sig.gear('P');
    const open = () => eng.state === 'on' && eng.model.uniforms('bg').u_mp[2] > 0;
    const videos = () => text.split('\n').filter((l) => / video of /.test(l));
    try {
        await until(() => st.diagnostics && st.diagnostics.frames > 3, 5000, 'the mirror\'s own map');
        assert.strictEqual(st.diagnostics.place, 'cluster map');
        assert.ok(eng.show().ok);
        let ms = await until(open, 25000, 'the window');
        console.log('PASS: the mirror\'s map opens in HORIZON, ' + ms + ' ms after Show (the start-up animation included)');
        await until(() => st.diagnostics.place === 'theme window 408x180', 2000, 'the place');
        await sleep(700);
        assert.strictEqual(videos().length, 1, 'one map, not two: ' + videos());
        assert.ok(/ on panel,.*shown/.test(videos()[0]), videos()[0]);
        await sleep(12000);
        assert.ok(open(), 'still open after 12 s of moving map\n' + log.lines.slice(-5).join('\n'));
        for (const kind of ['spotify', 'waze', 'launcher']) {
            show(kind);
            ms = await until(() => !open(), 3000, 'closed on ' + kind);
            await sleep(1500);
            assert.ok(!open());
            show('dashboard');
            const back = await until(open, 3000, 'open after ' + kind);
            console.log('PASS: ' + kind + ' closes it in ' + ms + ' ms; the Dashboard opens it in ' + back + ' ms');
        }
        settings.set('manualMode', 'LENS');
        await until(() => !open() && st.diagnostics.place === 'cluster map', 3000, 'given back on another look');
        settings.set('manualMode', 'HORIZON');
        await until(open, 20000, 'open again');
        eng.hide();
        await until(() => st.diagnostics.place === 'cluster map', 3000, 'given back on Hide');
        const n = st.diagnostics.frames;
        await until(() => st.diagnostics.frames > n + 3, 3000, 'the mirror goes on by itself');
        console.log('PASS: another look and Hide give the map back to the mirror\'s own place, and it goes on there');
        assert.strictEqual(eng.failCount, 0);
        assert.ok(!/RECUSADO/.test(mirror.out), mirror.out);
        assert.ok(eng.show().ok);
        await until(open, 25000, 'open for the last part');
        mirror.kill('SIGKILL');
        ms = await until(() => !open(), 4500, 'closed when the mirror dies');
        console.log('PASS: the mirror killed: closed in ' + ms + ' ms, Neskuchno goes on (' + eng.state + ')');
        assert.strictEqual(eng.state, 'on');
    } catch (e) {
        console.error(log.lines.slice(-12).join('\n') + '\n--- mirror\n' + mirror.out.split('\n').slice(-12).join('\n') + '\n--- status\n' + text.slice(0, 1500) + '\n' + JSON.stringify(st));
        throw e;
    } finally { clearInterval(feed); eng.stop(); ctl.destroy(); }
}
run().then(() => 0, (e) => { console.error(e.stack); return 1; }).then((code) => {
    kids.forEach((k) => k.kill('SIGKILL'));
    fs.rmSync(dir, { recursive: true, force: true });
    process.exit(code);
});
