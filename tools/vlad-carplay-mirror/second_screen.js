// SPDX-License-Identifier: MIT
'use strict';
/* Whether this unit's CarPlay is one that hook111 (github.com/Vizualyse/idrive-apps) can give a second screen: a map from the phone that does
 * not depend on the centre screen. hook111 knows one build of Cinemo's CarPlay library and leaves every other alone. This only reads files;
 * it installs, changes and starts nothing. */
const fs = require('fs');
const crypto = require('crypto');

const LIBRARY = '/usr/lib/cinemo/libNmeCarPlay.so';
const CARPLAY = '/usr/bin/carplay';
const RELEASES = ['/etc/os-release-id-dlt', '/etc/os-release'];
const HOOK111_LIBRARY = '8838c272f5e46715740e36e985e761b1d85a0b399376d0de2348c38309051fa5';

function sha256(file) {
    return new Promise((resolve) => {
        const h = crypto.createHash('sha256'), s = fs.createReadStream(file);
        s.on('data', (d) => h.update(d));
        s.on('error', (e) => resolve({ error: e.code || 'unreadable' }));
        s.on('end', () => resolve({ sha: h.digest('hex') }));
    });
}
/* the head unit's build, as G_20w28.3-1-2; empty when no file names one */
function build(files) {
    for (const f of files) {
        try { const m = /\b([A-Z]_\d\dw\d\d\.\d+(?:-\d+)*)/.exec(fs.readFileSync(f, 'utf8')); if (m) return m[1]; } catch (e) { /* the next */ }
    }
    return '';
}
/* { state: yes | no | unknown, library, carplay (sha256 or the error), build } */
function check(o) {
    const p = o || {};
    return sha256(p.library || LIBRARY).then((l) => sha256(p.carplay || CARPLAY).then((c) => ({
        state: l.error ? 'unknown' : l.sha === HOOK111_LIBRARY ? 'yes' : 'no',
        library: l.sha || l.error, carplay: c.sha || c.error, build: build(p.releases || RELEASES) })));
}
module.exports = { check, build, HOOK111_LIBRARY };
