# Third-party notices

Sahakari Voice itself is proprietary (see [LICENSE](LICENSE)). It uses the third-party components
below, which stay under their own licences.

| Component | Where it is used | Licence |
|---|---|---|
| Noto Sans Malayalam, Noto Sans Devanagari (Google) | `web/public/fonts/` (self-hosted, subset) | SIL Open Font License 1.1 |
| Roboto (Google) | `web/public/fonts/roboto-latin.woff2` (self-hosted, subset) | SIL Open Font License 1.1 |
| Node.js | runtime; the Windows bridge and SocietyLedger `.exe` files are Node single-executable applications | MIT and others (see the Node.js LICENSE) |
| Express | cloud server, SocietyLedger | MIT |
| ws | WebSocket server and client | MIT |
| React, React DOM | member app, admin, operator, office desk | MIT |
| Vite, @vitejs/plugin-react | web build (development only) | MIT |
| esbuild, postject | Windows bundle build (development only) | MIT |
| WinSW v2.12.0 | Windows service wrapper inside the installers | MIT |
| Inno Setup 6 | Windows installer builder (development only) | Inno Setup License |

Full licence texts come with each package in `node_modules/` (or at the project's own site). The
SIL Open Font License 1.1 is at https://openfontlicense.org.
