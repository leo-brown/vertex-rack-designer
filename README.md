# Vertex Rack Designer

A standalone fork of [Vertex](https://github.com/leo-brown/vertex) for planning 19-inch equipment racks in a browser. It uses the original viewer's bundled Three.js and orbit controls. The rack and device geometry is generated in millimetres.

## Repository layout

| Directory | Contents |
| --- | --- |
| [public/](public/) | Web root with the HTML entry point, styling and PHP workspace endpoint |
| [public/js/](public/js/) | Application startup, navigation, workspace storage, shared controls and viewer |
| [public/js/core/](public/js/core/) | Rack and room geometry, mounting rules, ports and cable routing |
| [public/js/editor/](public/js/editor/) | Editing controls, connection tables, undo and sharing |
| [public/js/render/](public/js/render/) | Three.js scenes and equipment renderers |
| [public/models/](public/models/) | Editable equipment and frame definitions by manufacturer |
| [database/](database/) | Schema and migrations |
| [scripts/](scripts/) | Catalogue packing for production |
| [tests/](tests/) | JavaScript and PHP tests |

From the repository root, run `npm test` with Node.js 22+ and `php tests/workspace.php` with PDO SQLite. No dependency installation is required.

## Run a shared workspace

Use PHP 8.2+ with PDO MySQL and MariaDB on an HTTPS host. Set the document root to `public/` or deploy its contents to the existing web root. The commands below assume you are in the repository root. Keep configuration, backups and SQL outside the web root.

1. Create a private database and load [schema.sql](database/schema.sql). Give the app SELECT and INSERT on `revisions`, SELECT, INSERT, UPDATE and DELETE on `browsers`, and SELECT, INSERT and DELETE on `view_links`. The default is a local Unix socket and a dedicated system and MariaDB user named `vertexrack` with socket authentication. Alternatively supply `RACK_DSN`, `RACK_USER` and `RACK_PASSWORD` to the PHP process and CLI outside the web root.
2. Use a dedicated PHP-FPM pool and serve the endpoint from the same origin. Disable caching for the endpoint. Check that a direct unauthenticated request receives HTTP 403.
3. Choose **Connect browser** in the browser holding the desired layouts. Approve only its pending ID by running `php public/workspace.php approve XXXX-XXXX-XXXX` as the app user. Browser IDs expire after ten minutes pending approval. A separate secure cookie grants access for 180 days.
4. On an empty database, review the rack names, download a backup, then explicitly save the local workspace. This leaves the original local copy untouched. Once populated, the server is the sole project source. Other browser profiles never merge their old projects.
5. To add a browser, choose **Connect browser** on it, then click **Saved** on a connected browser, enter the new ID and select **Approve browser**. All approved browsers can view and edit the same workspace and approve other browsers. Use **Saved** to sign out or download the entire workspace. An administrator can revoke access by deleting that browser's ID from `browsers`.

The application saves a complete JSON document per SQL revision, preserving rack IDs and room references together. Check for changes on focus and every 15 seconds while idle. If another browser wins a simultaneous save, download your unsaved copy before reloading. Keep independent database backups and monitor disk usage as revision history grows.

As the app user, `php public/workspace.php export` outputs the current revision and workspace. To restore a trusted full workspace download, run `php public/workspace.php restore CURRENT_REVISION < workspace.json`. Use the bare workspace object, extracting the `workspace` field first for a CLI export. This appends a revision only if the expected version still matches. The rack and room import buttons are for individual layouts.

### View-only links

Open a rack or data room and choose **Share → Create link → Copy link**. Anyone who has that URL can load the latest saved design without an approved browser. A rack link includes its devices and local cables. A room link includes its placements, linked racks, ODF bays and connections. Guests can explore the 3D views, open racks and trace cables. They cannot save changes or browse the workspace.

Choose **Share → Revoke link** to stop future loads. Existing copies and already loaded views remain visible. Creating a fresh link generates a different random GUID. Treat the full URL as private. The viewer sends the fragment in a POST body without browser credentials. Project IDs alone confer no access.

For installations predating sharing, back up the database, apply [migrate-sharing.sql](database/migrate-sharing.sql) once as the database owner, grant the app the table permissions above, deploy the updated files and run `php public/workspace.php identify` as the app user. The command adds missing GUIDs to the current designs in a new revision and leaves older revision documents intact. Reload open editors after upgrading. Existing projects start private.

### Browser-only mode

For a standalone static installation, set `data-storage="local"` on the HTML root in [public/index.html](public/index.html) before serving. For a local preview run `php -S 127.0.0.1:8080 -t public` and open [localhost](http://127.0.0.1:8080/). No PHP is needed in this mode. Browser-only layouts remain specific to that profile and origin. Server mode never falls back to local designs on connection failures.

## Design a rack

The right-hand groups start closed. Choose a heading to expand its tools. Selecting a device shows its settings, position and power controls. In a room, select an object to open **Placements**, then expand **Position and name** for exact coordinates.

- The **Projects** gallery shows your saved racks. Search by name or select a preview to open a rack. Use **All projects** to return.
- **New rack** creates a separate layout. Choose a style on creation or change it later with **Edit**. Both styles keep the 19-inch mounting width fixed and count up from U1 at the bottom.
  - **4-post standard** defaults to a 42U, 600 × 800 mm frame. Adjust height, outer width, depth and symmetric rail inset. Older layouts open in this style. Enable **Allow chassis overhang** for equipment that extends past the opposite rails.
  - **2-post comms** has two 76 mm deep uprights with full-width front and rear feet. Set the total foot depth and optionally the distance from the centre of the uprights to the rear edge. Leave **Rear foot** blank for equal feet. Devices mount on the front face. Select a device to see how far the chassis extends beyond the feet or how much space remains.
- On a four-post rack, choose **Front**, **Front inner**, **Rear inner** or **Rear** under **Mounting rails**. Change rails or U under **Selected device** with **Move**. Rear devices face outwards. **View front** always shows the selected device’s own front panel.
- **Inner offset** sets both inner pairs relative to their outer rails. The default is 75 mm where space permits. Enter 0 to omit them. A 350 mm frame with zero outer inset has rail pairs at 0, 75, 275 and 350 mm from the front.
- Devices can share the same U on different rails if their chassis fit without overlapping. The usage bars count mounted units per rail pair. Checks use nominal chassis depths and exclude plugs, cable bends and service space.
- Select a device, choose a vacant U and press **Add device**. Select a row or click a device to label it, move it, remove it or inspect its panels. The designer checks occupancy in both styles and chassis depth between the rails on four-post racks. It does not assess load capacity or mounting hardware.
- Select a device, cable or room placement and press **Backspace** or **Delete**. With cable details open, this removes just that lead. Removing a rack or ODF from the room also removes its room connections. The rack or bay projects and their local patch leads stay in Projects.
- Use **Undo** (⌘Z or Ctrl+Z) and **Redo** (⇧⌘Z or Ctrl+Shift+Z). The current tab remembers the last 50 edits per rack or room until reload. Restored layouts save normally. Text fields keep their native shortcuts.
- Switch between colour, shaded and wireframe views, toggle the floor grid, fit the view or open full screen. The front and rear rails show each U position.
- To fit the short Salicru lead, mount a TWIN RT3 UPS directly above its EBM on the same rails. Select either unit and tick **Connect battery lead**. **View battery lead** frames both plugs. Moving the units apart disconnects the lead. The overhang readout includes the loop. Its dimensions are visual estimates.
- **View front** and **View rear** isolate a device. Select a power inlet to inspect it. The socket meshes have local coordinates and a socket index for future cable connections.
- Layouts save automatically. **Export JSON** saves one layout to a file. **Import** validates a file and creates a separate rack. **Paste JSON** does the same for layout text in the gallery. A JSON array of exported layouts adds multiple projects at once. Keep these files outside the repository.

Height counts usable positions. Two-post frames have a fixed 2U base and 1U header outside that count. Two full-width plates at the top extend 75 mm beyond the front and rear post faces, independently of the foot depth. Four-post frames offer these plates as an option. When growing a rack, choose the first new position and whether to fill the gap with blanking plates. Devices at and above that position shift up together.

## Returning to a view

The URL fragment identifies the current project, view and selection. For example, `#room/1/plan` opens the first room in plan view. Refresh to resume a view, or use the browser's Back and Forward buttons to move between panes. Opening the plain site address resumes the last page in this browser. The logo and `#projects` open the gallery.

Camera position, pan and zoom are saved locally for each view. **Fit view** clears the saved camera for that view. Full screen resumes inside the browser window after a reload. Project links work across approved browsers. Camera coordinates stay on each device.

## Design a data room

Choose **New room** in Projects and enter the floor dimensions and ceiling height in millimetres. Add existing rack projects, or reserve a named rectangle of floor space. The room saves alongside its racks.

- **Fibre runway** adds an overhead U-shaped channel. **Ceiling support struts** is off by default. Enable it and save the runway to include suspension rods and brackets in that room. Enter the two arm centres and cross-run exits from the left wall (X). Measure the cross run, arm ends and mirrored side exits from the far wall (Z). The optional paired outlet turns down over a distribution frame. Heights are measured from the floor to the tray underside. The runway stays fixed when racks move. **Show** hides or reveals it without changing the saved design.
- **Plan** shows the entrance at the bottom. Double-click a rack to open its project. **Back to room** returns to the same plan with the rack selected. Drag placements in 10 mm steps or enter exact offsets from the left and far walls to the top-left corner of the footprint. Choose the front direction and press **Apply**. Teal edges mark rack fronts.
- Select a rack and use **Cable managers for this row** to space touching racks of the same style, depth and orientation. Choose covered 120 mm or open 200 mm managers at the ends and between racks. Check the preview before applying. The row expands to the right or towards the entrance. On four-post racks, **Front projection beyond rack** moves all managers in that row towards the aisle by the specified number of millimetres. Two-post managers stay centred on the posts. Select a small manager and choose **Open door** to swing the door out 90° on its left hinge. **Close door** folds it back. Each door position saves with its room. The plan shows the open leaf, but clearance checks use the fixed footprint. Choose **None** in all three fields to close the row again.
- **3D** lets you orbit, zoom and select racks. **Aisle** looks in from the entrance. In either view, double-click a rack or its label to edit it, or select it and choose **Open rack**. **Back to room** returns to the same view with the rack selected. Removing a placement keeps the rack project.
- Overlapping footprints, out-of-bounds placements and frames taller than the ceiling are rejected. Chassis projections at either end produce warnings. These checks include the fitted battery lead and exclude other cable bends, connectors and service clearance.
- Export the room and each linked rack separately for backup. A room file references racks by project name. When restoring individual files to an empty workspace, import the racks first, making sure each referenced name occurs exactly once, then import the room.

### Cable connections and device labels

Choose **Connections → + Add cable** in a rack to patch locally, or in the room to link different racks or ODF bays. Select the cable type, then each device and free port. Set the length in metres, jacket colour and outside diameter in millimetres. **Edit cable** changes or removes a link in the view where it was created.

- **Fibre** lists optical cages and fitted panels. Select simplex or duplex and choose LC or SC with UPC or APC independently at each end. Fixed panel adaptors set their own connector and polish. One transceiver takes one lead. A duplex panel patch reserves both sockets of the numbered pair. The planner checks physical port types only. Check the actual transceiver, speed, wavelength and polarity separately.
- **Ethernet** offers RJ45 data and management ports, rear LAN jacks and both faces of feed-through panels. Serial console sockets are excluded. Opposite-facing jacks in a rack route around the nearer side.
- **24F bundle** connects a fitted Outgoing LISA tray to a fitted IANOS module in a different rack. Both ends are bare splices. The bundle enters the side of the Outgoing cassette and the back of the rack module, leaving the front sockets free. On a fitted runway the bundles descend the right-hand ODF guide from the paired waterfall. Rack feeds use front drops and adjacent vertical managers. Automatic routing prefers open managers for rear splices. Select **Left** or **Right** in the bundle editor to follow a particular manager as viewed from the aisle. A missing manager is flagged until you refit it or change the cable route. The model assumes straight-through numbering from 1 to 24.

Open **Connections → Table view** to search by device, tray label, service or port. Filter by cable type and change jacket colour, diameter and length across rows before saving together. **Edit** opens the full port picker. **Trace** follows the connection in the current view. Room links are editable in the room and local patch cords in their own rack.

Select a cable in 3D, the plan or **Connections** to see its endpoints, length, route and spare or shortfall. A front patch on a spliced cassette also shows the corresponding remote fibres. Press Escape or close the card to dismiss it.

LISA patch leads leave the right edge of the left chassis and the left edge of the right chassis. Pairs are numbered from front to back. Incoming-to-Outgoing patches bend around a central ODF spool. Inter-rack fibre follows the shortest route between nearby runway exits. Ethernet and new links without a runway use an estimated direct overhead span. Estimates exclude storage loops and routing obstacles outside the runway. Moving equipment or changing the runway recalculates the path. Missing devices stay disconnected until you repair or remove the link.

**Routes** hides the cables independently of the runway. **Labels** controls floating device names and room badges. The browser remembers this setting across racks and rooms. Select a rack or zoom in to see names that would overlap in a wider view. The rack editor shows only the local part of a room link and names the other end in the sidebar.

Rack exports include local cords and device IDs. Export the room as well as its linked racks to preserve inter-rack connections. When importing, add the racks first so room references can resolve by project name.

### Optical distribution frames

In **Add to room**, select **Add CDR 1500 ODF**. Create two new 47U bays or link two existing bay projects. The [HUBER+SUHNER CDR 1500](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/optical-distribution-frames/racks/85109330/cdr-1500-47u-perf-flat-side-doors-l-rmiddle-door-solid) occupies one 1,500 × 328 mm footprint and stands 2,236 mm tall. The 300 mm body includes a central spool column. The floor plan reserves the full closed depth even when all three doors are removed. Each door can be refitted independently from **Placements**. Spool dimensions, mounting details and door hardware are approximate.

Choose **Open Incoming** (left) or **Open Outgoing** (right) to edit the equipment with the usual rack tools. The frame fixes each bay's dimensions. Removing the frame from a room keeps both bay projects. Export both bays along with the room to transfer a complete installation.

The LISA library includes black 6U [left](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/chassis/85109654/lisa-chassis-left-6u) and [right](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/chassis/85109657/lisa-chassis-right-6u) chassis with 12 cassette positions and a grey [7U right chassis](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/chassis/85109666/lisa-chassis-right-7u) with 15. Select a chassis and open **Device settings → Edit all trays**. Slot 1 is at the bottom. Each tray offers 24 fibre positions or 12 duplex pairs. Choose **2 × 24F LC/APC** for two independently patchable trays under a shared label. A retains the original port assignments. B has its own 24 sockets and splice feed. Choose LC/UPC or LC/APC independently of the printed label, service description and colour. Emptying a slot clears its label. Restoring a tray at the same address restores its connections.

## Maintaining the equipment library

Each device has a JSON file under [models/](public/models/). The [index](public/models/index.json) maps saved device IDs to those files in library order and defines the shared rack dimensions. Keep those IDs stable when moving files or correcting model names. Rack layouts store an ID and instance options such as a label or fitted modules. Keep site names, actual installations and layout backups outside the public library.

To add equipment that uses an existing shape, copy a similar model into its manufacturer's folder, edit the JSON and register a new ID in the index. Run `node --test tests/*.test.js` with Node.js 22 or later. No dependency installation is required. The tests build every model and round-trip it through a rack layout.

| Where to edit | What it controls |
| --- | --- |
| [Device file](public/models/ubiquiti/uf-olt.json) | Name, dimensions in mm, occupied units, sources, power sockets, optional hardware and geometry |
| [Network example](public/models/mikrotik/ccr2004-16g-2s-plus.json) | Port banks, legends, indicators, fan layout, PSU style and variant group |
| [Modular example](public/models/hubersuhner/ianos-standard-1u.json) | Bay coordinates, label limit and fibre count per module |
| [Cable managers](public/models/generic/cable-managers.json) | Available widths, open or covered construction and row defaults. Keep widths unique because saved rooms use them to identify managers. |
| [Fibre runway](public/models/generic/fibre-runway.json) | Channel profile, bends, joint dimensions, strut spacing, clearance and finishes |
| [Catalogue loader](public/js/core/catalog.js) | Reads definitions and resolves fitted options |
| [Rack logic](public/js/core/rack.js) and [mounting](public/js/core/mounting.js) | Validate equipment, rail positions and physical clearances |
| [Room logic](public/js/core/room.js) and [runway](public/js/core/runway.js) | Check floor placements, rows, drops and overhead clearances |
| [Shared controls](public/js/ui.js) and [rack panels](public/js/editor/rack-panel.js) | Format dimensions, manage full screen and display equipment options |
| [Renderer dispatch](public/js/render/models.js) and [render/](public/js/render/) | Cache geometry and draw shared components. Add a renderer for a new kind of shape. |

The origin is the centre of the front mounting plane. Looking at the front, positive X points right and positive Y points up. The chassis extends towards negative Z. Socket positions are X coordinates in that same frame. Network port banks list their X coordinates from the front. Printed labels use `[text, x, y, fontSize, bold, colour]`, with the final two fields optional.

Serve `public/` directly during development. To reduce HTTP requests in production, create a packed index in a **separate deployment directory**. In that directory this single file can replace the entire source catalogue. Rebuild it after editing any model.

```sh
mkdir -p dist/models
node scripts/pack-models.js > dist/models/index.json
```

## Equipment

| Device | Chassis W × D × H (mm) | Rear power |
| --- | --- | --- |
| [Ubiquiti UF-OLT](https://dl.ui.com/qsg/UF-OLT/UF-OLT_EN.html) | 442.4 × 285.6 × 43.7 | 1 or 2 AC power supplies |
| [MikroTik CCR2216-1G-12XS-2XQ](https://mikrotik.com/product/ccr2216_1g_12xs_2xq) | 443 × 367 × 44 | 2 |
| [MikroTik CCR2004-1G-12S+2XS](https://mikrotik.com/product/ccr2004_1g_12s_2xs) | 443 × 224 × 44 | 2 |
| [MikroTik CCR2004-16G-2S+](https://mikrotik.com/product/ccr2004_16g_2splus) | 443 × 210 × 44 | 2 |
| [MikroTik CRS326-24S+2Q+RM](https://mikrotik.com/product/crs326_24s_2q_rm) | 443 × 200 × 44 | 2 |
| Synology RackStation RS822RP+ | 430.5 × 483.6 × 44 | 2 |
| [MikroTik CRS518-16XS-2XQ-RM](https://mikrotik.com/product/crs518_16xs_2xq) | [443 × 268 × 44](https://cdn.mikrotik.com/web-assets/product_files/CRS518_16XS_2XQ_dimensions_230916.pdf) | 2 |

The [Synology RS822RP+ hardware guide](https://global.download.synology.com/download/Document/Hardware/HIG/RackStation/22-year/RS822RP%2B/enu/RS822RP%2B_HIG_enu.pdf) gives a 430.5 × 483.6 × 44 mm chassis and 480 × 518.6 × 44 mm including the ears. The designer measures depth from the mounting plane and models the handles projecting forward. Synology specifies four-post mounting. Two-post layouts show a support warning.

The OLT8’s left status LED is independent of its eight PON and two SFP+ indicators. Select **Off**, **Blue · Registered** (default), **Flashing blue** or **White** in the device inspector. These are simulated display settings.

Select an OLT8 and use **Rear power** to fit or remove its second AC module. **Fit second AC PSU to all UFiber OLT8 units** fills the spare bays in the current rack. Each fitted inlet has a separate rear view. New devices and older layouts start with one module.

The [Salicru SLC-3000-TWIN RT3 and 6B4BT000004 extended battery](https://www.salicru.com/catalog-en/slc-3000-twin-rt3.html) are separate 2U items (438 × 600 × 86 mm each). Select the **bottom U** of the pair for placement or moves. For example, U41 occupies U41 and U42. The display is illustrative and the rear layout is approximate.

The library also includes a [MikroTik CRS326-24G-2S+RM](https://mikrotik.com/product/CRS326-24G-2SplusRM) with 24 copper ports, two SFP+ cages and a rear DC jack (443 × 144 × 44 mm).

The [IANOS Standard 1U chassis](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/chassis/85102690/ianos-standard-chassis-1u) measures 482 × 328 × 44 mm including the mounting ears. Each of its six [double ribbon splice modules](https://www.hubersuhner.com/en/shop/product/fiber-cable-management/modules/85247274/ianos-double-ribbon-splice-module-12xsm-lcd-apc-g-657-a2-ns-tia-hs-inkl) holds 12 LC/APC duplex adapters. Select an IANOS chassis and choose **View front** to see the label holders. Tick a bay to fit a module, then type its label (up to 16 characters). Unticking removes the module and its label. Layout files store six entries in front view order, left to right from the top. A vacant bay is `null` and an unlabelled fitted module is `""`.

The other passive 1U models are illustrative. Assumed depths are 35 mm for the 24-port RJ45 feed-through panel, 300 mm for the 144-fibre panels (72 LC or LC/APC duplex adapters), 15 mm for the brush passthrough, and 2 mm for the blanking plate.

Active equipment models use product dimensions and reference photos. Fine details and connector positions are approximate. The fit check covers the chassis only. Allow additional space for handles, connectors and cable bends. Cable lengths are estimates. The planner does not simulate electrical loads.

Run `node --test tests/*.test.js` to check placement and layout validation. See [LICENSE](LICENSE) and [Three.js licensing](public/vendor/LICENSE).
