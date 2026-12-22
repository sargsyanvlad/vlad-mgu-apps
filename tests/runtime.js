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
        connect() {}
        drop(ref) { this.dropped = (this.dropped || 0) + 1; }
        set(ref, options) { this.updates.push(options); }
        frame(ref, bytes) { frames++; this.last = bytes.length; }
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
        if (id === './second_screen.js') return {check: () => Promise.resolve({state: 'yes', build: 'X', library: 'a', carplay: 'b'})};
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
    assert.strictEqual(client.options.visible, false, 'map slot starts hidden');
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
    // A theme takes the map into its window: a new hidden layer there, shown with its first frame at that size; and back.
    client.emit('host', 'map', {into: 'panel', shown: 1, x: 168, y: 220, w: 408, h: 180});
    assert.strictEqual(JSON.stringify([client.options.target, client.options.hosted, client.options.x, client.options.y, client.options.vw, client.options.vh, client.options.visible, client.options.contend]),
        JSON.stringify(['panel', 'map', 168, 220, 408, 180, false, false]));
    client.updates = [];
    tick();
    assert.strictEqual(client.last, 408 * 180 * 1.5, 'a frame of the window size');
    assert(client.updates.some((u) => u.visible === true));
    client.emit('host', 'hud', {into: 'panel', shown: 1, x: 0, y: 0, w: 200, h: 100});
    assert.strictEqual(client.dropped, 1, "another target's host is not ours");
    client.emit('refused', 'layer', 1, 'no room');
    assert.strictEqual(client.options.target, 'map', 'a refused window: back on the own target');
    client.emit('host', 'map', {into: 'panel', shown: 1, x: 168, y: 220, w: 408, h: 180});
    client.emit('disconnected');
    assert.strictEqual(JSON.stringify([client.options.target, client.options.vw, client.options.vh]), JSON.stringify(['map', 1088, 480]), 'renderer gone: own target');
    tick();
    assert.strictEqual(client.last, 1088 * 480 * 1.5);
    // Leaving Dashboard never sends a Spotify/fullscreen/launcher frame.
    const sent = frames;
    for (const kind of ['spotify', 'waze', 'launcher']) {
        make(kind, 'red', 'dark').data.copy(shot);
        tick();
        assert.strictEqual(frames, sent, kind + ' is not sent to the renderer');
        assert.strictEqual(client.updates[client.updates.length - 1].visible, false);
    }
    assert.strictEqual(writes[writes.length - 1].diagnostics.second.state, 'yes', 'the second-screen check is in the status');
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
