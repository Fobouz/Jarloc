# ASM 9.7 local runtime dependencies

The four unmodified JARs in this directory are ASM core, tree, util and analysis 9.7 from Maven Central (`org.ow2.asm`). They are distributed under the BSD 3-Clause license reproduced in [LICENSE.txt](LICENSE.txt).

[manifest.json](manifest.json) records each exact HTTPS artifact URL, size, SHA-256 and published checksum URL. The browser validates all four files against the manifest pinned in `src/core/cheerpj/asmArtifacts.json` before adding any to CheerpJ's virtual filesystem. It does not contact Maven Central or a public CORS proxy during normal use. The CheerpJ runtime itself still loads from its existing vendor URL.

To reproduce these files from the repository root, run `node scripts/fetch_asm.mjs`. The script checks both the pinned hashes and Maven Central's published hashes, and includes the license from [the official ASM license page](https://asm.ow2.io/license.html). It does not update versions or hashes.

The dependency hashes establish the identity and provenance of these artifacts, not universal bytecode compatibility. The ASM injection path remains experimental and aborts export when a requested replacement fails.
