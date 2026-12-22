// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EventEmitter = require('events');

// Run the real producer with fake vehicle/capture/renderer interfaces.
// No vehicle connection, firmware write, system service or screenshot is used.
async function run() {
    const timers = [];
    const subscriptions = {};
    const writes = [];
    let client, accept, captures = 0, frames = 0;
    const make = require('./frames').make;
    const shot = Buffer.from(make('dashboard', 'red', 'dark').data);
    let pendingCapture = null, delayCapture = false;
    const savedFiles = {};
    class Renderer extends EventEmitter {
        constructor() { super(); client = this; this.updates = []; }
        video(options) { this.options = options; return 1; }
        image(options) { this.options = options; return 1; }
        connect() { this.emit('ready'); }
        drop() { this.options = null; }
        status() { this.emit('status', 'upload: cap 1024 KB/s'); }
        set(ref, options) { this.updates.push(options); }
        frame(ref, bytes) { frames++; this.size = bytes.length; return true; }
        close() {}
    }
    const proxy = {
        init: () => Promise.resolve(),
        subscribe: (s) => { subscriptions[s.name] = s.onReceive; },
        getValue: () => Promise.resolve(false)
    };
    const fakeFs = {
        readFileSync: (p) => p === '/etc/group' ? 'tm_oap_app:x:1000:\n' : p === '/var/opt/vlad-carplay-mirror/view.json' ? JSON.stringify({profile:'overview'}) : shot,
        mkdirSync() {}, unlinkSync() {}, chownSync() {}, chmodSync() {},
        writeFileSync(p, bytes) { savedFiles[p] = bytes; },
        renameSync(from, to) { savedFiles[to] = savedFiles[from]; delete savedFiles[from]; }
    };
    const fakeNet = {
        createServer(fn) {
            accept = fn;
            const server = new EventEmitter();
            server.listen = (p, cb) => cb();
            return server;
        }
    };
    const moduleObject = {exports: {}};
    function requireFake(id) {
        if (id === 'fs') return fakeFs;
        if (id === 'net') return fakeNet;
        if (id === './map-output.js') return require('../tools/vlad-carplay-mirror/map-output');
        if (id === './dashboard.js') return require('../tools/vlad-carplay-mirror/dashboard');
        if (id === './cluster_render_client.js') return {ClusterRender: Renderer};
        if (id === '/usr/lib/someip.node') return {buildProxy: () => Promise.resolve(proxy)};
        if (id === 'child_process') return {execFile: (file, args, options, cb) => {
            captures++; if (delayCapture) pendingCapture = cb; else cb(null);
        }};
        return require(id);
    }
    requireFake.main = moduleObject;
    const proc = {
        argv: ['node', 'carplay-map-cluster.js', '--start-disabled', '--gate-initial', 'menu', '--fps', '6', '--cap-size', '960x360'],
        env: {}, on() {}, exit(code) { throw new Error('unexpected exit ' + code); }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../tools/vlad-carplay-mirror/carplay-map-cluster.js'), 'utf8'), {
        require: requireFake, module: moduleObject, Buffer, process: proc,
        console: {log() {}, error() {}}, setTimeout: (fn) => { timers.push(fn); return fn; }, clearTimeout() {}
    });
    for (let i = 0; i < 6; i++) await Promise.resolve();
    const tick = () => { assert(timers.length, 'producer schedules its next tick'); timers.shift()(); };
    const socket = new EventEmitter();
    socket.write = (s) => writes.push(JSON.parse(s));
    accept(socket);
    assert.strictEqual(client.options, undefined, 'no layer before a verified frame');
    assert.strictEqual(writes[0].enabled, false, 'default-off is reported to the real control protocol');
    assert.strictEqual(writes[0].profile, 'cluster', 'legacy More map setting migrates to Fit cluster');
    subscriptions.onScreenChange('PROJECTED');
    tick();
    assert.strictEqual(captures, 0, 'default-off does not capture even when CarPlay is visible');
    socket.emit('data', Buffer.from('{"cmd":"enable"}\n'));
    tick();
    assert.strictEqual(captures, 1, 'explicit enable captures one frame');
    assert.strictEqual(frames, 1, 'Dashboard frame reaches the renderer');
    assert(client.updates.some((u) => u.visible === true), 'explicit enable shows map');
    // Leaving Dashboard never sends a Spotify/fullscreen/launcher frame.
    const sent = frames;
    for (const kind of ['spotify', 'waze', 'launcher']) {
        make(kind, 'red', 'dark').data.copy(shot);
        tick();
        assert.strictEqual(frames, sent, kind + ' is not sent to the renderer');
        assert.strictEqual(client.updates[client.updates.length - 1].visible, false);
    }
    // Old clients cannot re-enable the dangerous unfiltered mode.
    socket.emit('data', Buffer.from('{"cmd":"layout-manual"}\n'));
    tick();
    assert.strictEqual(frames, sent, 'manual bypass is refused');
    make('dashboard', 'red', 'dark').data.copy(shot);
    tick();
    assert.strictEqual(frames, sent + 1, 'return to Dashboard resumes without an Enable press');
    socket.emit('data', Buffer.from('{"cmd":"view-overview"}\n'));
    const status = writes[writes.length - 1];
    assert.strictEqual(status.layout, 'auto');
    assert.strictEqual(status.profile, 'overview');
    assert.strictEqual(status.fit, 'fill');
    assert.strictEqual(JSON.parse(savedFiles['/var/opt/vlad-carplay-mirror/view.json']).schema, 2);
    assert.strictEqual(JSON.parse(savedFiles['/var/opt/vlad-carplay-mirror/view.json']).profile, 'overview', 'view profile saved outside version directory');
    // Screen changes during an in-flight screenshot must not show that screenshot.
    delayCapture = true;
    tick();
    const beforeRace = frames;
    subscriptions.onScreenChange('NATIVE');
    assert.strictEqual(client.updates[client.updates.length - 1].visible, false, 'BMW menu hides immediately');
    pendingCapture(null);
    assert.strictEqual(frames, beforeRace, 'late capture after native screen change is discarded');
    delayCapture = false;
    const capturesBeforeMenu = captures;
    subscriptions.onScreenChange('NATIVE');
    tick();
    assert.strictEqual(captures, capturesBeforeMenu, 'BMW menu does not capture or overwrite its map');
    assert.strictEqual(client.updates[client.updates.length - 1].visible, false);
    socket.emit('data', Buffer.from('{"cmd":"disable"}\n'));
    subscriptions.onScreenChange('PROJECTED');
    tick();
    assert.strictEqual(captures, capturesBeforeMenu, 'disable remains effective when CarPlay returns');
    assert.strictEqual(writes[writes.length - 1].enabled, false);
    // The theme hosts the map under its own layers. A new destination never
    // gets the old layer's pixels, even with capture in flight.
    socket.emit('data', Buffer.from('{"cmd":"enable"}\n'));
    const host = {into:'panel', target:'map', shown:1, x:168, y:220, w:408, h:180, src_w:1088, src_h:480};
    client.emit('host', 'map', host);
    tick();
    assert.strictEqual(client.options.hosted, 'map');
    assert.strictEqual(client.options.target, 'panel');
    assert.strictEqual(client.options.vw, 408);
    assert.strictEqual(client.options.vh, 180);
    assert.strictEqual(client.size, 408*180*1.5);
    const shown = frames;
    delayCapture = true;
    tick();
    client.emit('host', 'map', Object.assign({},host,{shown:0}));
    pendingCapture(null);
    delayCapture = false;
    tick();
    assert.strictEqual(frames, shown, 'popup suppresses pending and subsequent frames');
    assert.strictEqual(client.options, null);
    client.emit('host', 'map', Object.assign({},host,{y:620}));
    tick();
    assert.strictEqual(frames, shown, 'out-of-bounds host rejected');
    client.emit('host', 'map', {into:''});
    tick();
    assert.strictEqual(client.options.target, 'map');
    assert.strictEqual(client.options.vw, 1088);

    // A genuine second display is owned by the navigation producer. It can
    // keep drawing while this process yields without capturing the CID.
    const native = 'layer 83 video of waze-on-cluster on map, content z 0: shown\n  42 sent, 0 unchanged';
    client.emit('status', native.replace('on map','on hud'));
    tick();
    assert.strictEqual(client.options.target, 'map', 'HUD has no effect');
    delayCapture = true;
    tick();
    client.emit('status', native);
    const startNative = frames, startCaptures = captures;
    pendingCapture(null);
    delayCapture = false;
    tick();
    assert.strictEqual(client.options, null, 'mirror drops its layer for the independent stream');
    assert.strictEqual(writes[writes.length-1].source, 'independent');
    make('spotify', 'red', 'dark').data.copy(shot);
    tick();
    subscriptions.onScreenChange('NATIVE');
    client.emit('status',native.replace('on map','on panel'));
    tick();
    assert.strictEqual(captures,startCaptures,'no centre-display capture while independent');
    assert.strictEqual(frames,startNative, 'no stale in-flight frame during handoff');
    client.emit('status',native.replace('shown','hidden'));
    tick();
    assert.strictEqual(frames,startNative,'BMW menu remains hidden without a feed');
    subscriptions.onScreenChange('PROJECTED');
    tick();
    assert.strictEqual(frames,startNative,'Spotify remains hidden without a feed');
    make('dashboard', 'red', 'dark').data.copy(shot);
    tick();
    assert.strictEqual(frames,startNative+1,'Dashboard resumes after the source stops');
    client.emit('host','map',host);
    tick();
    client.emit('disconnected');
    tick();
    assert.strictEqual(client.options,null,'no replay of the last hosted frame on reconnect');
    client.emit('ready');
    tick();
    assert.strictEqual(client.options.target,'map','reconnect starts with a fresh stock slot');
    console.log('PASS: independent handoff, hosted viewport, popup, races, privacy and reconnect');

    // A tall map fitted into a wide slot retains its top and bottom, with neutral black margins.
    const img = {width: 4, height: 8, channels: 4, bgr: false, data: Buffer.alloc(4 * 8 * 4)};
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
        const i = (y * 4 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 20 + y * 25;
        img.data[i + 3] = 255;
    }
    const opts = {outW: 16, outH: 8, crop: {x: 0, y: 0, w: 4, h: 8}, fit: 'contain', scale: 'nearest'};
    const atlas = moduleObject.exports.processToYUV(img, opts);
    assert.strictEqual(atlas.length, 16 * 8 * 1.5);
    assert.strictEqual(atlas[6], 20, 'top of the source remains visible');
    assert(Math.abs(atlas[7 * 16 + 6] - 195) <= 1, 'bottom of the source remains visible');
    assert.strictEqual(atlas[0], 0, 'margin luma is black');
    assert.strictEqual(atlas[128], 128, 'margin chroma is neutral');
    const cover = moduleObject.exports.processToYUV(img, Object.assign({}, opts, {fit: 'cover'}));
    assert(cover[0] > atlas[6], 'cover crops the source vertically');
    const wide = {outW: 4, outH: 16, crop: {x: 0, y: 0, w: 4, h: 8}, fit: 'contain'};
    const letterbox = moduleObject.exports.processToYUV(img, wide);
    assert.strictEqual(letterbox[0], 0, 'top letterbox is black');
    assert.strictEqual(letterbox[4 * 4], 20, 'map begins below the letterbox');
    console.log('PASS: contain retains full map; neutral pillarbox and letterbox margins');
    console.log('PASS: default-off, Dashboard-only transitions, automatic return, legacy bypass refused, profile persistence, capture race, disable');
}
run().catch((e) => { console.error(e.stack); process.exitCode = 1; });
