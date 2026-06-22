
# SwarmUI Vendor Source

Vendored source:
- vendor/SwarmUI

Upstream:
- mcmonkeyprojects/SwarmUI

Pinned upstream commit:
- see docs/upstream/SwarmUI_COMMIT.txt

Copied source:
- vendor/SwarmUI/src/BuiltinExtensions/GridGenerator

Owned mutation surface:
- src/Extensions/StateAwareGridGenerator

Rules:
- Do not edit vendor/SwarmUI as product code.
- Treat vendor/SwarmUI as read-only upstream reference source.
- Product changes belong in src/Extensions/StateAwareGridGenerator.
- Do not claim compatibility with SwarmUI extension loading until the loader path is read and verified.
- Do not claim implementation completion without build/test evidence.
