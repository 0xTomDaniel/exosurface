# Pinned vendored runtime

Installed Spec Chat commit: `b466e350f720cf72072c6dfd23701a2d29d2e4b0` (https://github.com/0xTomDaniel/spec-chat).

Spec page runtime (`.viz`) and style (`.style`) installed the documented way (Spec Chat README `#install-and-onboarding`): `<spec-chat clone>/scripts/install-spec-chat --specs docs/specs` at the repo top, from a clone at the commit above. To pin a newer head: remove `docs/specs/.viz` and `docs/specs/.style` (the installer keeps an existing differing copy), rerun the installer from the clone at that head, restore this file, `tsconfig.json` and `vendor/echarts-5.5.1/upstream-package.json`, then update the commit above and each sha256 below.

Not maintained source here: `scripts/source-inventory.json` classifies each file below as `vendored-dependency` against its sha256 (format `audit-table`), and the source-integrity gate fails if the bytes change. The pages and mockups load `runtime.js` and `spec.css` with script and link tags; neither is imported by Node nor part of the plugin build or release. ECharts provenance (npm archive and member hashes) is in `vendor/echarts-5.5.1/ORIGIN.json`.

| File | Reason | SHA256 |
| --- | --- | --- |
| docs/specs/.viz/runtime.js | Spec Chat page runtime, `skill/review-spec/assets/viz/runtime.js` at the commit above | 0fdf099cf7e6ffcd743670dcca891b6b3f1e9296e8c6344b1985e751a7e32057 |
| docs/specs/.style/spec.css | Spec Chat page style, `skill/shape-spec/assets/style/spec.css` at the commit above | de15c501e2b5394c5d888b5f0779645b830bca96331eb1b0f2c9f2657b3c373d |
| docs/specs/.viz/vendor/echarts-5.5.1.min.js | ECharts 5.5.1 `dist/echarts.min.js`, from Spec Chat's viz vendor tree at the commit above | e84270bd0cd5bdf60fefc26d00c2a391cb2e81f4d26a7a9ee16185a54773a3cf |
| docs/specs/.viz/vendor/echarts-5.5.1/ORIGIN.json | ECharts and bundled zrender provenance, from Spec Chat's viz vendor tree at the commit above | 7c876e92ba7fde7de3847d434f982376b88b828a232b59f883d0496722d812c7 |
| docs/specs/.viz/vendor/echarts-5.5.1/LICENSE | ECharts 5.5.1 licence notice, from Spec Chat's viz vendor tree at the commit above | 634293835b43a6dd2094fa39182a3d9a6b9ca43b7fdb9ac354e8037af2a3093a |
| docs/specs/.viz/vendor/echarts-5.5.1/NOTICE | ECharts 5.5.1 notice, from Spec Chat's viz vendor tree at the commit above | fa99ac3af859d0e13166906dc53a73ad34a08898da7e8ae83407275496e9e30c |
| docs/specs/.viz/vendor/echarts-5.5.1/licenses/LICENSE-d3 | d3 licence notice shipped with ECharts 5.5.1, from Spec Chat's viz vendor tree at the commit above | e1211892da0b0e0585b7aebe8f98c1274fba15bafe47fa1f4ee8a7a502c06304 |
| docs/specs/.viz/vendor/echarts-5.5.1/licenses/LICENSE-zrender | zrender 5.6.0 licence notice (bundled in echarts.min.js), from Spec Chat's viz vendor tree at the commit above | a681e9d183c72b4af4856935893805eb48c08f0f5a3f260203db7444c20fb98a |
| docs/specs/.viz/vendor/echarts-5.5.1/upstream-package.json | repo-local: unchanged published echarts 5.5.1 `package/package.json`, not an installation project; not shipped by Spec Chat | 78efb370bada0361462e889b79cf3ff3609ed789a9338d56d1e1a02b4cf75551 |
