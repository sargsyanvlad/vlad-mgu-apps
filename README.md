# CarPlay Map Mirror for MGU Store

Experimental Store packaging of [isaakbruno2/carplay-map-cluster](https://github.com/isaakbruno2/carplay-map-cluster).
It mirrors the **Dashboard** map already on the centre screen into an iDrive 7 instrument cluster.
It does not add a second CarPlay video stream and does not patch BMW's CarPlay executable.

## Install from the car

1. Keep the standard sources `robertnisipeanu/mgu-store` and `robertnisipeanu/idrive-apps` enabled and online.
2. Add this repository in **Store → Settings → Add source** and choose **Branch main**.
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

## In a cluster theme (0.2.0)

A theme that takes the `map` target into its own picture (cluster-render's "Hosting from layers"; Neskuchno 0.19.0 on: look **HORIZON**, setting **HORIZON: the phone's map**) shows this mirror's map in its window. The mirror then draws there, cropped to fill the window, and goes back to the cluster's own map place when the theme hides or ends. It needs cluster-render 0.8.2 or newer. Nothing else changes: the map is there only while CarPlay Dashboard is on the centre screen, and this app still has to be enabled after each start of the head unit. Checked with both apps against cluster-render's test build on a computer, not in a car.

## Is a map independent of the centre screen possible here? (0.2.1)

The app shows a line `2nd screen: YES / NO; <build>; lib …; cp …`. YES: this unit's CarPlay library is the one that [hook111](https://github.com/Vizualyse/idrive-apps) can make ask the phone for a second screen. This app only reads and compares the files; it does not install or use hook111.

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
