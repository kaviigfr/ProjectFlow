# Source and binary distribution obligations

Copyright (C) 2026 AMKGeethika

## Source-only release boundary

Publish only reviewed tracked source, project documentation, manifests/lockfiles,
and included notices. Exclude node_modules, `.next`, `target`, JARs, native
libraries, Docker image archives, browser profiles, credentials and database dumps.
A Dockerfile references base images; publishing the recipe alone does not convey
those image layers. Installing dependencies privately is distinct from conveying
a package/image to another recipient. Browser-served JS is distributed code too.

Include root LICENSE/NOTICE, this attribution documentation, full Apache Wrapper
license/NOTICE, and the Feather/Next MIT notices for included/adapted or historical
upstream files. Keep original headers intact. The five removed public SVGs were
unreferenced; the favicon is auto-discovered by Next, so it was replaced with the
original `icon.svg` rather than called unused. Removed files remain in Git history;
retaining their upstream notices matters for a repository with history.

For original ProjectFlow source, preserve AGPL notices/license, identify changes
when distributing modified versions, and provide the source/build/install material
required by the license. The explicit project grant is version 3 only. Merely
publishing source does not require a running service or a production deployment.
For a modified network deployment, section 13 requires a prominent source offer
to interacting users for that running version. No deployed offer was tested here.

## Additional gates before any binary/container release

| License / material in dependency metadata | Concrete redistribution work |
| --- | --- |
| MIT, ISC, BSD-2/3, 0BSD, BlueOak | Preserve applicable copyright, permission, disclaimer and attribution texts; comply with any non-endorsement clauses. Do not strip notices during bundling. |
| Apache-2.0 (Wrapper, Spring and others) | Include license; preserve required notices/attributions and any applicable upstream NOTICE; identify modified files; do not imply trademark permission. |
| MPL-2.0 (`lightningcss`, platform binaries, `axe-core`) | Preserve notices and tell recipients how to obtain exact covered source, including modifications, under MPL. Maintain source availability for distributed executable covered files. Review secondary-license restrictions before combining covered source; do not relicense everything simply because the app is AGPL. |
| LGPL-3.0-or-later (sharp's libvips platform dependencies) | Supply required license/notices and matching library source, including native dependency modifications/build scripts. For a combined work, allow permitted library modification/reverse engineering; use a suitable shared-library replacement mechanism or provide the materials needed to recombine/relink. Assess installation-information obligations where applicable. A generic upstream homepage is not an exact-source offer. |
| Mixed licenses in sharp native/WASM packages | Inspect the actual platform payload and transitive libraries, not just npm's top-level expression. The installed libvips package README lists additional MPL-1.1, fontconfig, Freetype, IJG/zlib and codec/patent terms absent from the flattened lockfile inventory. Resolve those for the selected target before redistribution. |
| CC-BY-4.0 (`caniuse-lite` data) | If data is conveyed, retain supplied creator/source and license attribution, link to CC-BY-4.0, indicate modifications, and avoid implying endorsement. If used only at build time and absent from the output, record that exclusion rather than inventing a data attribution obligation for code that does not contain it. |
| Python-2.0 / CC0-1.0 | Preserve applicable license/history/disclaimer notices; inspect actual included files and changes. CC0 does not grant trademark/patent rights. |
| Maven/JDK/OS/browser components | Generate a resolved, exact-version inventory from the actual JAR/image. Retain embedded META-INF notices, review dual-license alternatives and exceptions, and collect required sources/notices for the JRE, OS and native layers. Container separation does not erase redistribution obligations. |
| ProjectFlow AGPL-3.0-only | Provide the required exact Corresponding Source and build/install material with a compliant distribution mechanism; preserve notices and change information. A source link to a different revision is insufficient. |

The source lockfile includes 357 MIT, 37 Apache-2.0, 17 ISC, 13 MPL-2.0,
10 LGPL-3.0-or-later and four mixed Apache/LGPL(/MIT) entries, plus the
other permissive/data licenses listed in the JSON inventory. These counts cover
all platform variants, not the dependencies in a particular release image.
A test/build tool in devDependencies is not automatically present in output;
verify actual files before deciding which licenses must accompany that output.

## Required binary evidence (not completed here)

1. Freeze revision, target platform, toolchain and artifact hashes.
2. Inventory actual Next output, backend JAR and container layers, including native
   sublibraries; record versions, origin, licenses and excluded build-only tools.
3. Package the full required notices/licenses and exact required source/relinking
   materials or compliant source offers. Test their availability as a recipient.
4. Verify the network source link and maintain source availability/recovery.
5. Review compatibility for the actual combination and obtain missing permissions.

**Binary/container distribution: NO-GO until these gates are completed.**
No dependency changes or removals were used to avoid obligations.

## Primary references

- [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html), sections 4–6 and 13.
- [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0), section 4.
- [MPL-2.0 FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) and [license](https://www.mozilla.org/en-US/MPL/2.0/).
- [LGPL-3.0 text](https://spdx.org/licenses/LGPL-3.0-only.html), sections 2 and 4; preserve the actual upstream “or later” option.
- [CC-BY-4.0 legal code](https://creativecommons.org/licenses/by/4.0/legalcode), section 3.

This is a release engineering checklist, not a claim that unresolved downstream
payloads have been legally cleared.
