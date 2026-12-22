# CarPlay Map Mirror for MGU Store

Experimental Store packaging of [isaakbruno2/carplay-map-cluster](https://github.com/isaakbruno2/carplay-map-cluster).
It mirrors the **Dashboard** map already on the centre screen into an iDrive 7 instrument cluster.
It does not add a second CarPlay video stream and does not patch BMW's CarPlay executable.

## Branch codex/carplay-cluster · 0.1.4

An opt-in [HORIZON window](https://github.com/sargsyanvlad/neskuchno/blob/codex/carplay-cluster/docs/MAP.md) can host the Dashboard mirror. The service honours placement, hide and release events. It pauses capture and relinquishes its layer when it detects a Maps on cluster video layer. This branch is bench-tested only. Test screen changes while parked.

**Background maps require a separate phone feed.** With an unsupported CarPlay build, switching to music or BMW menus still hides the mirror. For an independent feed test, disable Mirror, hide Neskuchno and use Maps on cluster on the stock display. Record when you open another CarPlay app and when you enter iDrive. Allow 90 seconds per screen and verify a changed route visually. Save the original application's log archive outside the repository.

```sh
python3 tools/check_background.py /path/to/woc-logs-test.tar.gz --carplay 2026-12-22T15:00:00+04:00 --idrive 2026-12-22T15:02:00+04:00
```

Substitute real switch times including offsets. Omit both for a whole-log summary. The tool reads only `samples.log` and rotations using the [upstream sampler format](https://github.com/robertnisipeanu/idrive-apps/blob/f2b4eabf3da09078a88ea79749768a125cdb5192/native/waze-on-cluster/daemon/src/sampler.rs). It counts seconds with incoming frames, pictures offered to the cluster, and both in the same sample. `last_both` is the last such second relative to the switch. Renderer uploads include unrelated clients. Gaps are inconclusive. Counters alone cannot identify Yandex or prove a visible, live route.

For a side-by-side bench comparison, check out the `codex/carplay-cluster` branch of both repositories in sibling directories. Run `node tests/horizon.js` from this repository. It exercises both real JavaScript clients against a simulated renderer, including a rejected frame, handoff, popup and release. Use `NESKUCHNO_PATH` for another checkout location. This branch uses the same component IDs as main. Keep the app and its service together. If a newer version is installed, use the bench test and avoid an in-place downgrade.

## Install from the car

1. Keep the standard sources `robertnisipeanu/mgu-store` and `robertnisipeanu/idrive-apps` enabled and online.
2. Add this repository in **Store → Settings → Add source** and choose **Branch codex/carplay-cluster**.
3. Install **CarPlay Map Mirror**. Store installs the service, cluster renderer and app privacy dependency first.
4. Use **Store → Settings → Restart head unit** when requested.
5. Set **Instrument cluster → Central display area → Map view**.
6. Open **CarPlay Map Mirror** and press **Enable map mirror**.
7. Open CarPlay Dashboard: map on the left, widgets on the right.

Version **0.1.2** is Dashboard-only: the dock's 3×3 app-grid button and map region identify Dashboard, independently of the card colour. A nonmatching frame is never sent; the mirror hides on Spotify, fullscreen maps, the app launcher, BMW menus or capture failures. Returning to Dashboard resumes automatically while enabled. Unknown layouts fail closed. No unfiltered/manual mode is available.

**View** now starts at **Fit cluster** (0.1.3): the entire selected map crop is contained, with its aspect ratio preserved, inside the 504×368 rectangle at (286,72) of the 1088×480 map layer. This is the UI safe rectangle advertised by the upstream CarPlay patch (`native/waze-on-cluster/patch/carplay_patch.js`, `SAFE_DEFAULT`). The rest of the map layer is black. This compact view prevents the producer itself from putting map labels behind the gauges; the exact overlap of stock widgets on this car remains to be checked.

The button cycles **Fit cluster → Balanced → More map → Larger details**, and saves the choice. Balanced and Larger details fill the full layer with cropping; More map fills it with nonuniform scaling. Those older full-layer modes can be obscured by the cluster. Settings from 0.1.2 or earlier migrate to Fit cluster once; subsequent choices persist. The crop excludes the dock, right cards and ETA strip. The app does not remove BMW's gauges/media widgets or change firmware.

Capture runs serially at up to 6 fps, with no screenshot queue. A rejected layout is checked again after a 200 ms capture cycle; disable and native-screen events hide immediately, including during in-flight capture. Screenshot time and the cluster renderer's slot arbitration add latency: zero-delay switching is not guaranteed. Diagnostics show frame count, capture-cycle time and the map slot state.

The mirror starts **off after every head-unit boot**. Enable it in the app when wanted.
Closing the control app leaves an enabled mirror running. **Disable map mirror** returns the map slot.
To remove it, remove the app and then **CarPlay Map Mirror service** in Store.

## Limits and verification

- Upstream reports success on a G20 with firmware G_20w28.3 and CarPlay 0.20.20.
- Version 0.1.0 was tried on an X3 G01: capture and cluster output worked, but automatic layout detection and scaling were incorrect. Version 0.1.3 adds a compact safe-area view after 0.1.2 gating/cropping; its behaviour still needs confirmation on that vehicle. No BMW emulator validation was performed.
- Capture assumes a 1920×720 centre surface and a high cluster map slot of 1088×480. Other display layouts may need calibration.
- The upstream service targets about 6 fps. This is a screen mirror, not a replacement for a current native CarPlay implementation.
- The service checks capture/native-library/renderer prerequisites during install. Missing prerequisites refuse activation.
- Store package discovery, source packaging, protocol controls, and default-off capture behaviour are checked offline.
- No firmware binaries, BMW SDK, root keys, VINs, tokens or diagnostic logs are included.

Do not enable this mirror and another app claiming the same map slot simultaneously.

## Source and licences

See [THIRD_PARTY.md](THIRD_PARTY.md) and `LICENSES/`. Source components are pinned to the commits listed there.
The companion app links BMW's SDK already present on the owner's MGU at installation time.
