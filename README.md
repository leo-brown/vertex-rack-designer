# Vertex Rack Designer

A standalone fork of [Vertex](https://github.com/leo-brown/vertex) for planning 19-inch equipment racks in a browser. It uses the original viewer's bundled Three.js and orbit controls. The rack and device geometry is generated in millimetres.

## Run

Serve the repository root with a static web server. For a local session:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open http://127.0.0.1:8080/ in a browser with WebGL 2. No build step, external assets or application server are needed.

## Design a rack

- The **Projects** gallery shows your saved racks. Search by name or select a preview to open a rack. Use **All projects** to return.
- **New rack** creates a separate layout. **Edit** changes the rack dimensions. The default is a 42U, 600 × 800 mm four-post frame. U1 is at the bottom. The 19-inch mounting width stays fixed while the outer width, height, depth and symmetric rail inset are adjustable.
- Select a device, choose a vacant U and press **Add device**. Select a row or click a device to move it, remove it or inspect its panels. The designer checks occupancy and chassis depth against the space between the rails.
- Switch between colour, shaded and wireframe views, toggle the floor grid, fit the view or open full screen. The front and rear rails show each U position.
- **View front** and **View rear** isolate a device. Select an IEC inlet to inspect it. The socket meshes have local coordinates and a socket index for future cable connections.
- Layouts save in browser storage for the current origin. **Export JSON** saves one layout to a file. **Import** validates it and creates a separate rack. Keep these files outside the repository.

## Equipment

| Device | Chassis W × D × H (mm) | Rear AC inlets |
| --- | --- | --- |
| [Ubiquiti UF-OLT](https://dl.ui.com/qsg/UF-OLT/UF-OLT_EN.html) | 442.4 × 285.6 × 43.7 | 1 fitted PSU, 1 spare bay |
| [MikroTik CCR2216-1G-12XS-2XQ](https://mikrotik.com/product/ccr2216_1g_12xs_2xq) | 443 × 367 × 44 | 2 |
| [MikroTik CRS326-24S+2Q+RM](https://mikrotik.com/product/crs326_24s_2q_rm) | 443 × 200 × 44 | 2 |

The visual models use product dimensions and reference photos. Fine details and connector positions are approximate. The fit check covers the chassis only. Allow additional space for handles, connectors and cable bends. Cable routing and electrical simulation are future work.

Run `node --test tests/*.test.js` to check placement and layout validation. See [LICENSE](LICENSE) and [Three.js licensing](vendor/LICENSE).
