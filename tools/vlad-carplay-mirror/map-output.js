// SPDX-License-Identifier: MIT
'use strict';

// The host event has no client identity. Only accept full map views inside
// the G05 panel. Never render a bad or hidden placement over the stock map.
function placement(ev) {
    if (ev.into === '') return null;
    const {x, y, w, h} = ev;
    if (ev.into !== 'panel' || ev.shown !== 1 ||
        ![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 ||
        w < 64 || h < 32 || w % 4 || h % 2 || x + w > 1920 || y + h > 652 ||
        (ev.src_x || ev.src_y || (ev.src_w && ev.src_w !== 1088) || (ev.src_h && ev.src_h !== 480))) return false;
    return {target: 'panel', hosted: 'map', x, y, w, h};
}

// A separate Maps on cluster producer owns the navigation if present.
// Do not use a HUD feed, another app's video or a disabled/stalled layer.
// "waiting" and "suspended" must be allowed to acquire the slot we held.
function independent(text) {
    return typeof text === 'string' &&
        /^layer \d+ video of waze-on-cluster on (?:map|panel), [^:\r\n]+: (?:shown|waiting|suspended)\b/m.test(text);
}

class MapOutput {
    constructor(cr, args, w, h, changed) {
        this.cr = cr;
        this.args = args;
        this.stock = {target: args.target, x: 0, y: 0, w, h};
        this.host = null;
        this.active = false;
        this.changed = changed;
        this.epoch = 0;
        this.ready = false;
        this.priority = false;
        this.lastStatus = null;
        this.lastPoll = null;
        this.ref = 0;
        this.visible = false;
        cr.on('ready', () => {
            this.ready = true;
            this.poll(Date.now());
        });
        cr.on('disconnected', () => {
            this.ready = false;
            this.host = null;
            this.priority = false;
            this.lastStatus = this.lastPoll = null;
            this.reset();
        });
        cr.on('host', (target, event) => {
            if (target !== 'map' || args.target !== 'map' || !this.ready) return;
            this.host = placement(event);
            this.reset();
        });
        cr.on('status', (text) => {
            if (!this.ready || !this.active || args.target !== 'map' || typeof text !== 'string') return;
            const prior = this.priority;
            this.priority = independent(text);
            const first = this.lastStatus === null;
            this.lastStatus = Date.now();
            if (prior !== this.priority || first) this.reset();
        });
    }
    enable(on) {
        if (this.active === on) return;
        this.active = on;
        this.priority = false;
        this.lastStatus = this.lastPoll = null;
        this.reset();
        this.poll(Date.now());
    }
    poll(now) {
        if (!this.active || !this.ready || this.args.target !== 'map') return;
        if (this.lastStatus !== null && (now < this.lastStatus || now - this.lastStatus > 2500)) {
            this.lastStatus = null;
            this.reset();
        }
        if (this.lastPoll === null || now < this.lastPoll || now - this.lastPoll >= 750) {
            this.lastPoll = now;
            this.cr.status();
        }
    }
    source() {
        if (!this.active) return 'off';
        if (!this.ready || (this.args.target === 'map' && this.lastStatus === null)) return 'checking';
        if (this.priority) return 'independent';
        if (this.host === false) return 'hidden';
        return this.host ? 'panel' : 'dashboard';
    }
    allowed() {
        const mode = this.source();
        return mode === 'panel' || mode === 'dashboard';
    }
    hide() {
        this.epoch++;
        if (this.ref && this.visible) this.cr.set(this.ref, {visible: false});
        this.visible = false;
    }
    reset() {
        this.hide();
        if (this.ref) this.cr.drop(this.ref);
        this.ref = 0;
        this.changed();
    }
    // Allocate lazily. No layer and no cached pixels during handoff, reconnect
    // or disable. A change of placement invalidates even pending captures.
    publish(pixels, frame) {
        const dst = this.host || this.stock;
        const cr = this.cr;
        if (!this.ref) {
            const o = Object.assign({contend: this.args.contend, visible: false}, dst);
            if (this.args.mode === 'video') {
                this.ref = cr.video(Object.assign(o, {vw: dst.w, vh: dst.h, fps: Math.max(1, Math.round(this.args.fps)), stall_ms: 1500}));
            } else {
                this.ref = cr.image(Object.assign(o, {iw: dst.w, ih: dst.h, sampling: 'bilinear'}));
            }
            if (!this.ref) throw new Error('Renderer rejected map layer');
        }
        const accepted = this.args.mode === 'video'
            ? cr.frame(this.ref, pixels, frame) : cr.pixels(this.ref, null, pixels);
        if (!accepted) {
            this.hide();
            throw new Error('Renderer rejected map frame');
        }
        if (!this.visible) cr.set(this.ref, {visible: true});
        this.visible = true;
    }
}

module.exports = { MapOutput, independent, placement };
