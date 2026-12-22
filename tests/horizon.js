// SPDX-License-Identifier: MIT
'use strict';
// Check the two codex/carplay-cluster checkouts together. Use the real JS
// clients and protocol bytes. The renderer and phone are simulated here.
const assert = require('assert');
const path = require('path');
const nsk = process.env.NESKUCHNO_PATH || path.resolve(__dirname, '../../neskuchno');
const { MapWindow, BOX } = require(path.resolve(nsk, 'shared/nsk_map'));
const { MapOutput } = require('../tools/vlad-carplay-mirror/map-output');
const Panel = require(path.resolve(nsk, 'shared/cluster_render_client')).ClusterRender;
const Mirror = require('../tools/vlad-carplay-mirror/cluster_render_client').ClusterRender;

function endpoint(client) {
    const messages = [];
    client.connected = true;
    client.sock = { write(buf) {
        assert.strictEqual(buf.readUInt32LE(0), buf.length - 4);
        if (buf[4] === 0x4a) messages.push(JSON.parse(buf.slice(5).toString()));
        else {
            assert.strictEqual(buf[4], 0x46);
            messages.push({op:'frame', ref:buf.readUInt32LE(5), size:buf.length - 19});
        }
        return true;
    }};
    return {
        send(event) {
            const bytes = Buffer.from(JSON.stringify(event));
            const header = Buffer.alloc(5);
            header.writeUInt32LE(bytes.length + 1, 0);
            header[4] = 0x4a;
            // Make the decoder reassemble the message.
            client._data(header);
            client._data(bytes);
        },
        take(op) {
            const i = messages.findIndex(m => m.op === op);
            assert(i >= 0, 'missing ' + op + ' in ' + JSON.stringify(messages));
            return messages.splice(i, 1)[0];
        }
    };
}

const hello = {ev:'hello', proto:1, backend:'id7', host_layers:1, host_hide:1, targets:'map:1088x480,panel:1920x720'};
const panel = new Panel('neskuchno'), producer = new Mirror('vlad_carplay_map');
const host = endpoint(panel), mirror = endpoint(producer);
const window = new MapWindow(panel, hello);
const output = new MapOutput(producer, {mode:'video', fps:6, target:'map'}, 1088, 480, () => {});
const horizon = {to:{key:'hz'}, morphT:1, startupActive:() => false, reveal:1, vis:1};
let now = 0;
panel.on('hosting', (target, ev) => window.hosting(target, ev));
panel.on('status', text => window.status(text, now));
function request() {
    const msg = host.take('host');
    assert.strictEqual(msg.into, 'panel');
    assert.strictEqual(msg.target, 'map');
    host.send({ev:'hosting', target:'map', into:'panel', state:'live'});
    mirror.send(Object.assign({ev:'host', src_x:0, src_y:0, src_w:1088, src_h:480}, msg));
    return msg;
}
function report(name, sent, id) {
    now += 500;
    const text = 'layer ' + id + ' video of ' + name + ' on panel, content z 0: shown\n  ' + sent + ' sent, 0 unchanged\n';
    mirror.send({ev:'status', text});
    host.send({ev:'status', text});
    return window.step(now, true, horizon, false);
}

host.send(hello);
mirror.send(hello);
output.enable(true);
mirror.take('status');
mirror.send({ev:'status', text:'no layers'});
assert.strictEqual(output.source(), 'dashboard');
assert.strictEqual(window.step(now, true, horizon, false), null);
assert.strictEqual(request().shown, 1);
assert.strictEqual(output.source(), 'panel');
const [x, y, w, h] = BOX;
const pixels = Buffer.alloc(w * h * 3 / 2);
assert.throws(() => output.publish(pixels.slice(1), 0), /rejected map frame/);
assert.strictEqual(output.visible, false);
output.publish(pixels, 1);
const layer = mirror.take('layer');
assert.strictEqual(layer.target, 'panel');
assert.strictEqual(layer.hosted, 'map');
assert.deepStrictEqual([layer.x, layer.y, layer.vw, layer.vh], [x, y, w, h]);
assert.deepStrictEqual(mirror.take('frame'), {op:'frame', ref:layer.ref, size:pixels.length});
assert.strictEqual(report('vlad_carplay_map', 1, 12), null);
output.publish(pixels.fill(90), 2);
mirror.take('frame');
assert.strictEqual(report('vlad_carplay_map', 2, 12), BOX);

// Switching producer invalidates previously observed counters.
assert.strictEqual(report('waze-on-cluster', 100, 13), null);
assert.strictEqual(output.source(), 'independent');
assert.strictEqual(mirror.take('drop').ref, layer.ref);
assert.strictEqual(report('waze-on-cluster', 101, 13), BOX);
assert.strictEqual(window.step(now, true, horizon, true), null);
assert.strictEqual(request().hide, 1);
mirror.send({ev:'status', text:'no layers'});
assert.strictEqual(output.source(), 'hidden');
assert.strictEqual(window.step(now, false, horizon, false), null);
assert.strictEqual(host.take('unhost').target, 'map');
mirror.send({ev:'host', target:'map', into:''});
assert.strictEqual(output.source(), 'dashboard');
console.log('PASS: both JS clients, hosted YUV frames, producer change, popup hide and stock map return');
