# Third-party materials

Copyright (C) 2026 AMKGeethika applies to original ProjectFlow material only.
Upstream files retain their copyrights and licenses; the project
AGPL-3.0-only declaration does not replace them.

| Material | Origin / license | Treatment |
| --- | --- | --- |
| `backend/mvnw`, `backend/mvnw.cmd` | Apache Maven Wrapper 3.3.4, Apache-2.0 | Original headers unchanged; full license and upstream NOTICE in `licenses/` |
| Inline SVG geometry in `frontend/src/components/dashboard-icon.tsx` and `notification-bell.tsx` | Conservative Feather Icons v4.29.2 attribution, MIT; Cole Bemis | Full upstream notice in `licenses/Feather-MIT.txt`; no claim of exclusive ProjectFlow authorship over upstream geometry |
| Adapted SVG geometry in `frontend/src/components/icons/messaging-icon.tsx` | Lucide ISC and inherited Feather MIT | Preserve `frontend/src/components/icons/LUCIDE-LICENSE.txt` with the component |
| Removed `frontend/public/{next,vercel,file,globe,window}.svg` | Byte-identical to Next.js v15.0.0 starter template, MIT | Unreferenced in application code; removed from current tree; retain `licenses/Next-MIT.txt` (2024) for historical copies |
| Removed `frontend/src/app/favicon.ico` | Byte-identical to eight create-next-app 16.4.5 templates, MIT | Original historical asset may remain under MIT; 2024 and 2025 Vercel notices are preserved in `licenses/Next-MIT.txt` and `licenses/Next-2025-MIT.txt`; current favicon replaced by original SVG |
| `frontend/src/app/icon.svg` | Original geometric ProjectFlow icon prepared for this release | Copyright (C) 2026 AMKGeethika, AGPL-3.0-only |
| Fonts | CSS names Arial, Helvetica, Inter and system fallbacks | No font binaries, remote font imports or font redistributions found |

The team glyph shares Feather users geometry (including the distinctive
`M16 3.13a4 4 0 0 1 0 7.75` path), with adapted coordinates and circle encoding.
Other simple line glyphs resemble Feather conventions; the MIT notice is included
conservatively without claiming a precise source for every common geometric shape.
The notification bell receives the same conservative attribution. The messaging icons are distributed as attributed inline SVGs. These are adapted icons, not an
endorsement by their upstream authors. Starter logos confer no trademark rights.

See `docs/release/asset-provenance.json` for comparisons and upstream license
hashes. The historical favicon match is verified from the locally cached npm tarball,
with SHA-512 integrity verified against cached registry metadata. Earlier
comparisons against different releases were inconclusive and are superseded.

## Dependencies

`docs/release/npm-license-inventory.json` contains 459 locked dependency entries,
all with declared license metadata. Platform variants are included even when not
installed on this machine. No dependency code, node_modules, built frontend,
executable JAR, browser or container image is included in the source release.
Manifest/lockfile references are not copies of those packages.

See [distribution obligations](docs/release/DISTRIBUTION-OBLIGATIONS.md) for the
concrete distinction between a source-only repository and binaries/containers.
The lockfile is not a complete native-library SBOM or legal compliance certificate.
Preserve all upstream license and NOTICE files when actually redistributing code.
