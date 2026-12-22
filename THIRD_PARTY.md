# Source attribution

- Map producer and companion app: Isaak, https://github.com/isaakbruno2/carplay-map-cluster/tree/2ab4318d6fcc981ffc647597ae91c7d6405de4ec.
  Producer and service carry MPL-2.0 notices; app source carries GPL-3.0-or-later notices.
  The upstream top-level licence describes MPL-2.0 for its code. Original notices are preserved;
  this distribution conservatively includes both licences and the complete source.
- ClusterRender JavaScript client: Copyright (C) 2026 Robert Nisipeanu, MPL-2.0,
  https://github.com/robertnisipeanu/idrive-apps/blob/f2b4eabf3da09078a88ea79749768a125cdb5192/native/cluster-render/js/cluster_render_client.js.
  This is public client source, not BMW firmware or an SDK.
- New packaging, preflight, tests and service definition: MIT.

Local adaptations: unique app/service/socket identities; English controls; Store manifest and dependencies;
hidden initial layer; default-off startup; bounded service restarts; installation prerequisite checks.

Version 0.1.1 adds manual Dashboard selection, contain scaling for YUV video, and control-app diagnostics/settings.

Version 0.1.2 replaces the colour-card heuristic with an original MIT-licensed dock-grid detector, removes unfiltered mirroring, adds persistent view presets and rejects late captures after native-screen changes.

Version 0.1.3 adds original shared map-placement geometry. The 504×368 at 286,72 UI safe rectangle is referenced from the upstream CarPlay patch; no patch code or firmware is installed by this mirror.

Version 0.2.0 updates the unmodified ClusterRender client to the commit above and adds original code that moves the map into a cluster theme's window (cluster-render's "Hosting from layers").
