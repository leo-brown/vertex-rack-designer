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
| [database/](database/) | Database schema |
| [scripts/](scripts/) | Catalogue packing for production |
| [tests/](tests/) | JavaScript and PHP tests |

From the repository root, run `npm test` with Node.js 22+ and `php tests/workspace.php` with PDO SQLite. No dependency installation is required.

## Run a shared workspace

Use PHP 8.2+ with PDO MySQL and MariaDB on an HTTPS host. Set the document root to `public/` or deploy its contents to the existing web root. The commands below assume you are in the repository root. Keep configuration, backups and SQL outside the web root.

1. Create a private database and load [schema.sql](database/schema.sql). Give the app SELECT and INSERT on `revisions`, SELECT, INSERT, UPDATE and DELETE on `browsers` and `demos`, and SELECT, INSERT and DELETE on `view_links`. The default is a local Unix socket and a dedicated system and MariaDB user named `vertexrack` with socket authentication. Alternatively supply `RACK_DSN`, `RACK_USER` and `RACK_PASSWORD` to the PHP process and CLI outside the web root.
2. Use a dedicated PHP-FPM pool and serve the endpoint from the same origin. Disable caching for the endpoint. Check that a direct unauthenticated request receives HTTP 403.
3. Choose **Connect browser** on the first device. Approve only its pending ID by running `php public/workspace.php approve XXXX-XXXX-XXXX` as the app user. Browser IDs expire after ten minutes pending approval. A separate secure cookie grants access for 180 days.
4. On an empty server, choose **Start new workspace**. Use **Import** to add any existing rack or room files.
5. To add a browser, choose **Connect browser** on it, then click **Saved** on a connected browser, enter the new ID and select **Approve browser**. All approved browsers can view and edit the same workspace and approve other browsers. Use **Saved** to sign out or download the entire workspace. An administrator can revoke access by deleting that browser's ID from `browsers`.

The application saves a complete JSON document per SQL revision, preserving rack IDs and room references together. Check for changes on focus and every 15 seconds while idle. If another browser wins a simultaneous save, download your unsaved copy before reloading. Keep independent database backups and monitor disk usage as revision history grows.

As the app user, `php public/workspace.php export` outputs the current revision and workspace. To restore a trusted full workspace download, run `php public/workspace.php restore CURRENT_REVISION < workspace.json`. Use the bare workspace object, extracting the `workspace` field first for a CLI export. This appends a revision only if the expected version still matches. The rack and room import buttons are for individual layouts.

### View-only links

Open a rack or data room and choose **Share → Create link → Copy link**. Anyone who has that URL can load the latest saved design without an approved browser. A rack link includes its devices and local cables. A room link includes its placements, linked racks, ODF bays and connections. Guests can explore the 3D views, open racks and trace cables. They cannot save changes or browse the workspace.

Shared rooms and racks open with **Labels** off. Visitors can turn labels on during their visit. Reloading resets the shared view and leaves the editor’s preferences alone.

Choose **Share → Revoke link** to stop future loads. Existing copies and already loaded views remain visible. Creating a fresh link generates a different random GUID. Treat the full URL as private. The viewer sends the fragment in a POST body without browser credentials. Project IDs alone confer no access.

### Browser-only mode

For a standalone static installation, set `data-storage="local"` on the HTML root in [public/index.html](public/index.html) before serving. For a local preview run `php -S 127.0.0.1:8080 -t public` and open [localhost](http://127.0.0.1:8080/). No PHP is needed in this mode. Browser-only layouts remain specific to that profile and origin. Server mode never falls back to local designs on connection failures.

## Design a rack

The right-hand groups start closed. Choose a heading to expand its tools. Selecting a device shows its settings, position and power controls. In a room, select an object to open **Placements**, then expand **Position and name** for exact coordinates.

- The **Projects** gallery shows your saved racks. Search by name or select a preview to open a rack. Use **All projects** to return.
- **New rack** creates a separate layout. Choose a style on creation or change it later with **Edit**. Both styles keep the 19-inch mounting width fixed and count up from U1 at the bottom.
  - **4-post standard** defaults to a 42U, 600 × 800 mm frame. Adjust height, outer width, depth and symmetric rail inset. Enable **Allow chassis overhang** for equipment that extends past the opposite rails.
  - **2-post comms** has two 76 mm deep uprights with full-width front and rear feet. Set the total foot depth and optionally the distance from the centre of the uprights to the rear edge. Leave **Rear foot** blank for equal feet. Choose **Front** or **Rear** under **Mounting rails**, or click an empty U on the corresponding face. Each pair has its own usage bar. Select a device to see how far the chassis extends beyond the feet or how much space remains.
- On a four-post rack, choose **Front**, **Front inner**, **Rear inner** or **Rear** under **Mounting rails**.
- **Orientation** sets which way the device’s front panel faces. Choose **Front** or **Rear** in the library or when clicking an empty U. To turn a mounted device around, select it, expand **Position and clearance**, change **Orientation** and click **Move**. Leave the rails and U unchanged to use the opposite face of the same strip. Check **Allow chassis overhang** in rack settings if the equipment extends past the outer rails. **View front** always shows the selected device’s own front panel.
- **Inner offset** sets both inner pairs relative to their outer rails. The default is 75 mm where space permits. Enter 0 to omit them. A 350 mm frame with zero outer inset has rail pairs at 0, 75, 275 and 350 mm from the front.
- Devices can share the same U on different rails if their chassis fit without overlapping. The usage bars count mounted units per rail pair. Checks use nominal chassis depths and exclude plugs, cable bends and service space.
- Select a device, choose a vacant U and press **Add device**. Select a row or click a device to label it, move it, remove it or inspect its panels. The designer checks occupancy in both styles and chassis depth between the rails on four-post racks. It does not assess load capacity or mounting hardware.
- Select a device, cable or room placement and press **Backspace** or **Delete**. With cable details open, this removes just that lead. Removing a rack or ODF from the room also removes its room connections. The rack or bay projects and their local patch leads stay in Projects.
- Use **Undo** (⌘Z or Ctrl+Z) and **Redo** (⇧⌘Z or Ctrl+Shift+Z). The current tab remembers the last 50 edits per rack or room until reload. Restored layouts save normally. Text fields keep their native shortcuts.
- Switch between colour, shaded and wireframe views, toggle the floor grid, fit the view or open full screen. The front and rear rails show each U position.
- To fit a battery lead, mount a compatible UPS directly above or below its battery on the same rails with both facing the same way. Select either unit and tick **Connect battery lead**. **View battery lead** frames both plugs. Moving the units apart disconnects the lead. The overhang readout includes the loop. Its dimensions are visual estimates.
- **View front** and **View rear** isolate a device. Select a power inlet to inspect it. Use **Choose from list** to find the other end while a device is isolated.
- Layouts save automatically. **Export JSON** saves one layout to a file. **Import** validates a file and creates a separate rack. **Paste JSON** does the same for layout text in the gallery. A JSON array of exported layouts adds multiple projects at once. Keep these files outside the repository.

Height counts usable positions. Two-post frames have a fixed 2U base and 1U header outside that count. Two full-width plates at the top extend 75 mm beyond the front and rear post faces, independently of the foot depth. Four-post frames offer these plates as an option. When growing a rack, choose the first new position and whether to fill the gap with blanking plates. Devices at and above that position shift up together.

## Returning to a view

The URL fragment identifies the current project, view and selection. For example, `#room/1/plan` opens the first room in plan view. Refresh to resume a view, or use the browser's Back and Forward buttons to move between panes. Opening the plain site address resumes the last page in this browser. The logo and `#projects` open the gallery.

In rack and room views, point at a port or tray and scroll in, or spread two fingers over it. Camera position, pan and zoom are saved locally for each view. **Fit view** clears the saved camera for that view. Full screen resumes inside the browser window after a reload. Project links work across approved browsers. Camera coordinates stay on each device.

### Lights and shadows

Use **Lights** in the 3D room, aisle or rack toolbar to switch between daylight and low light. With the lights off, cool perimeter lighting and a soft floor reflection keep the racks visible. Equipment LEDs retain their simulated state. Use **Colour** in rack view to see the LEDs. Use **Settings → Advanced 3D settings → Contact shadows** to control shading independently. Both settings default to on and are remembered in this browser across rooms and racks.

Use **Labels** to show rack and device names. Double-click a rack or bay name to open it. Zoom in or select a placement if there is too little space to show every device label.

## Design a data room

Choose **New room** in Projects and enter the floor dimensions and ceiling height in millimetres. Choose **Add to room** to place saved racks, select a model from the room catalogue or reserve a named rectangle of floor space. The room saves alongside its racks.

- **Fibre runway** adds an overhead U-shaped channel. **Ceiling support struts** is off by default. Enable it and save the runway to include suspension rods and brackets in that room. Enter the two arm centres and cross-run exits from the left wall (X). Measure the cross run, arm ends and mirrored side exits from the far wall (Z). The optional paired outlet turns down over a distribution frame. Heights are measured from the floor to the tray underside. The runway stays fixed when racks move. **Show** hides or reveals it without changing the saved design.
- **Plan** shows the room layout and optional runway without cable runs. The entrance is at the bottom. Double-click a rack to open its project. **Back to room** returns to the same plan with the rack selected. Drag placements in 10 mm steps or enter exact offsets from the left and far walls to the top-left corner of the footprint. Choose the front direction and press **Apply**. Teal edges mark rack fronts.
- Select a rack and use **Cable managers for this row** to space touching racks of the same style, depth and orientation. Choose small (120 mm) or medium (200 mm) managers at the ends and between racks. Both sizes are open at the top so leads drop straight in from the waterfall spout. Check the preview before applying. The row expands to the right or towards the entrance. On four-post racks, **Front projection beyond rack** moves all managers in that row towards the aisle by the specified number of millimetres. Two-post managers stay centred on the posts. Choose **None** in all three fields to close the row again.
- In **3D** or **Aisle**, click a small or medium manager to lift off its lid. Click a cable inside to trace it. Click the empty channel, empty space or another placement to put the lid back. This inspection leaves the saved room unchanged. On a small manager, use **Remove lid** to keep the channel open after deselection. **Refit lid** restores it. Both actions keep the same footprint.
- **3D** lets you orbit, zoom and select racks. **Aisle** looks in from the entrance. In either view, double-click a rack or its label to edit it, or select it and choose **Open rack**. **Back to room** returns to the same view with the rack selected. Removing a placement keeps the rack project.
- Overlapping footprints, out-of-bounds placements and frames taller than the ceiling are rejected. Chassis projections at either end produce warnings. These checks include the fitted battery lead and exclude other cable bends, connectors and service clearance.
- Export the room and each linked rack separately for backup. A room file references racks by project name. When restoring individual files to an empty workspace, import the racks first, making sure each referenced name occurs exactly once, then import the room.

### Create a room demo

Open **Demos** in the room sidebar to **Play** or **Edit** a saved demo. Play shows the latest saved draft with the current room. Public links use the published shots and audio. Select **Use the latest saved room layout** before publishing to show the current racks and cabling each time the link opens. Leave it off to freeze the layout at publication.

In **3D** or **Aisle**, choose **Create demo** to capture the opening camera position. The editor and live player render the 16:9 view at the display’s pixel density, up to 2×. Drag to orbit, right-drag to pan and scroll to zoom. Use **+ Capture view** for each destination. Select a shot to change its caption, sound or timing, or choose **Replace view** to adjust the framing.

Use **Visible layers** to choose which structures and cable families appear on arrival. Clear all seven for an empty room. A captured view inherits the selected shot’s lighting and layers. Scrubbing restores each shot independently of the room toolbar.

Use **Lights off for this shot** to dim the demo scene on arrival. In **Cable highlights**, choose an **End-to-end fibre trace** to pulse the connected path through the patch panel, ODF and street cable. Select the same fibre on successive shots to keep following it. The demo leaves your room lighting preference alone.

Use **Cable highlights** to trace up to four connections on a shot. Choose the end to label and edit its text. Leave the text blank for a line alone. Highlight the same cable on consecutive shots to keep the trace visible during the pan.

For a reveal at 8 seconds, set **Arrive at** to 8 and **Pan for** to 1. The camera holds until 7 seconds, then eases into position. A pan of 0 makes a cut. **Voiceover** accepts an audio file or a microphone recording up to 4 MB. Narration starts at the beginning and extends the final hold if needed. Demos support up to 120 shots and 10 minutes.

**Play demo** previews the sequence. **Save demo** keeps it in the workspace. **Publish link** shares the selected room layout and narration with anyone who has the link. Live layouts reapply the published fibre privacy setting on every load. **Republish** updates the same link. **Revoke link** stops future access. Browser-only installations save drafts locally and have no public links.

To share just the picture and sound, choose **Download video**. Keep the tab visible while the browser records in real time. The file is 720p MP4 or WebM depending on browser support.

### Cable connections and device labels

Click a free fibre, RJ45 or IEC port in the 3D rack or room. Start at either end. The selected socket turns blue and compatible free sockets have a green outline. Click one or **Choose from list**, check the lead and select **Save cable**. Press Escape or click the first socket again to cancel. Clicking an occupied socket traces its cable. Leads within one rack are saved with that rack, even when created in the room.

Choose **Connections → + Add cable** in a rack to patch locally, or in the room to link different racks or ODF bays. Select the cable type, then each device and free port. Set the length in metres, jacket colour and outside diameter in millimetres. Select **Edit** on the cable details card to change either endpoint or the lead properties from the rack or room. Changes are saved in the original project and can be undone from the current view.

- **Fibre** lists optical cages and fitted panels. Click either half of a free pair for duplex. Switching to simplex keeps the exact socket you clicked. PON ports and half-used pairs start in simplex. Choose LC or SC with UPC or APC independently at each end. Fixed panel adaptors set their own connector and polish. One transceiver takes one lead. A simplex LC optic uses the left socket when upright and the right socket when inverted. A duplex panel patch reserves both sockets of the numbered pair. The planner checks physical port types only. Check the actual transceiver, speed, wavelength and polarity separately.
- **10G DAC** connects two SFP+ ports with a single copper lead. The default is a black 1 m cable. **40G DAC** uses QSFP+ at both ends.
- **25G AOC** connects two SFP28 cages with a light blue jacket. Choose a manager side as you face the rack. For a room link this applies at both ends of the runway. In automatic mode, aligned ports on adjacent racks can use the shared vertical manager directly. The **Fibre** filter controls visibility. Both ends include pull tabs by default. Choose **Without pull tabs** under **Connector style** for plain boots.
- **IEC power** runs from a numbered PDU or UPS outlet to an equipment inlet. To route behind a four-post rack, mount the PDU on **Rear** and the device on **Front**. Choose C14 → C13 in black, white, blue, orange or red, or C20 → C19 in black. Leads start at 3 m. Unsupported spans sag according to the available slack. The route estimate follows the curve and leaves any excess as spare. Change the length in the cable editor or table to check the estimated spare length. For the 8-way PDU, choose **C20 → C19**, the UPS C19 outlet and the PDU’s left C20 input. To feed a 12-way PDU, choose a numbered C19 outlet on the 8-way and the 12-way’s captive input. The planner routes the attached cord directly and measures from its strain relief. PDU depths and cord shapes are estimates. The planner checks connector types only.
- **Rear cable clips** guide local power leads from a forward-facing C13 strip on the rear rails to rear device inlets. Enter free U positions for each rail, as viewed from the front. Fit a rear-facing brush directly above the strip or a contiguous bank of strips to take leads through it. With clips on both sides, a brush can split dual feeds between rails. Without a brush, leads cross above the strips to the rail nearest the inlet. Check the spare length after changing clip positions.
- In the room’s **Connections** tab, choose **Edit → Power route** on an inter-rack IEC lead. **Between racks** runs low between side-by-side racks. If a captive lead faces into the rack, it turns through the free U immediately below its strip. **Underfloor** requires C19 to C20 and floor openings on both racks. **Overhead** forces a high crossing. **Automatic** uses the floor when eligible and the overhead path otherwise. The preview shows the route length and spare cable.
- **Trace** highlights selected jackets in pink in the 3D rack and room views. The highlight pulses every 2.5 seconds unless reduced motion is enabled. Select a patch to follow its connected fibres through the ODF to the street. Select a 24F bundle, a 12F sleeve or an incoming jacket in the overhead basket to trace every strand it carries. Other services sharing a later bundle stay unlit. Incoming jackets and sleeves follow the fitted trays and have read-only details.
- **Ethernet** offers RJ45 data and management ports, rear LAN jacks and both faces of feed-through panels. SFP+ and SFP28 cages are also available with RJ45 modules. Each module reserves its cage, so it cannot also take a fibre. Serial console sockets are excluded. With a front brush immediately above a management port, managed copper leads rise through that brush. Rear coupler leads can use the openings in the shared manager between adjacent racks. A recorded external destination appears in the trace until a rear lead is added.
- For a local fibre patch between two front ports, choose **Direct**, **Left manager** or **Right manager** under **Routing**. Left and right are viewed from the aisle. The patch stays with the rack, and its route uses the adjacent manager fitted in the room. If the manager is missing, refit it or change the route in **Edit cable**.

- **24F bundle** connects a fitted Outgoing tray to a compatible splice module in a different rack. Both ends are bare splices. The bundle enters the side of the Outgoing cassette and the back of the rack module, leaving the front sockets free. On a fitted runway the bundles descend the right-hand ODF guide from the paired waterfall. Rack feeds use front drops and adjacent vertical managers. Automatic routing prefers open managers for rear splices. Select **Left** or **Right** in the bundle editor to follow a particular manager as viewed from the aisle. A missing manager is flagged until you refit it or change the cable route. The model assumes straight-through numbering from 1 to 24.

Double-click a fitted LISA cassette in a room or rack to open **Tray View**. You can also choose it in the ODF placement inspector or the rack's cassette list. Each tray has 24 individually numbered fibres. Paired cassettes have independent A and B rows. Select a fibre to connect, edit or trace a patch. New tray patches start in simplex mode. Existing duplex leads appear on both fibres.

The **CDR/NGR breakout plate** is a 4U accessory under Spacers & cable management. With the Fibre layer on, a fitted entry follows the labelled 24F rows of the left-hand LISA chassis below it. Jackets are ordered by their first fitted row, bottom to top. Trays with the same service share one jacket across chassis boundaries. The optional **breakoutLabels** map on the plate records printed jacket markings by service. Each 12F element enters its own black sleeve. The sleeves from each jacket gather under a separate hook-and-loop band and attach to the left wall. Four sleeves travel together to each 48F tray and divide into two per 24F cassette. A single fitted row receives just two. They do not occupy front sockets or create extra patch records.

In BFX the incoming street jackets follow a wire basket above the back of the runway. The **Runway** layer controls the basket and its open wall brackets. **Fibre** controls the jackets. In the runway editor, measure rear exits along the wall and side exits from the back wall. When a waterfall opens above a suitable vertical manager, cables use that opening in preference to a neighbouring drop.

Incoming trays show the spine fibre number alongside the coloured local socket, saved customer or node and traced equipment port. Select a fibre for the full list of streets served. The optional **ponStreets** field on each OLT maps PON numbers to street names from the service export. These are a snapshot of coverage, not splitter locations. Search for a street in Cable Plan or Fibre Map. Repatching updates the port and streets, leaving manual labels and evidence on the socket.

Choose the tray code, service, colour and label format. The connected-end format uses the workspace's cable naming rules. An individual fibre label overrides its generated text. **Save labels** keeps those overrides with the cassette. **Print tray card** prints the current 24-fibre legend.

Choose **Connections** in the room toolbar or **Connections → Table view** in a rack to search by device, tray label, service or port. Filter by cable type and change jacket colour, diameter and length across rows before saving together. **Edit** opens the full port picker. **Trace** follows the connection in the current view. Room links are editable in the room and local patch cords in their own rack.

Open **Connections → Cable labels** for the filtered inventory or choose **Cable labels** on a selected cable. **Settings** opens the same inventory with nothing selected. Search by endpoint or printed text and filter by holder size. Disconnected leads and patches inside the ODF are excluded. Trunks between the ODF and rack panels are included.

In the 3D room or rack, **Layers → Cable tags** controls the yellow holders independently of pop-out labels. Black text appears on clear tape, so the holder or equipment face supplies the background colour. Click a holder to trace its cable. Selecting a copper lead also highlights the patch on the opposite face of each connected RJ45 coupler. Unrelated tags disappear until the trace closes. When spare cable is omitted from a short rendered route, the preview reduces the gaps to keep both rigid holders on the lead. Saved measurements stay unchanged. Shared views generate text from the endpoints available to guests and omit private print overrides.

Both holders carry the same left-aligned lines in physical cable order. The A and B prefixes print in bold. Under **Label format and printer stock**, choose the name style, prefixes, rack and port details. Initials shorten `border-X` to `b-X` and keep `bng-X2` intact. Compact optical port names identify the socket, for example `qsfp28-2`. Modular panels use the printed module name and local fibre number. For example, `I-X2 1–24/F2` means fibre 2 on the module marked `X2 1 - 24`. An unnamed module uses its slot number, such as `M1`. Enter a replacement for either line to keep that text through renames and repatching. Clear it to resume automatic naming. **Use defaults** resets the current cable. **Save changes** stores edits, including those on other filtered rows.

Set the distance from each connector to the near edge of the holder in centimetres (5–30 cm). Holder length is in millimetres. The default is a 30 mm holder at 10 cm from each end, reduced to fit short leads. The model uses diameter per jacket. A single 2 mm jacket and two bonded 2 mm jackets have separate designs. An exact size match links to the build library. Other sizes show the required fit. Clear **Fit labels to this cable** to omit both tags from the model and print job. Re-enable it to restore the saved text and measurements. Shared views retain holder visibility and placement while keeping text overrides private.

Tick the end or ends to print. Only visible selections enter the print job. The default is one copy per selected end. The browser prints one label per page. Match paper dimensions to the stock, disable headers and footers and print at 100% scale. Total height includes the clear tail. Printable height covers just the text area.

Select a cable in 3D or **Connections** to see its endpoints, length, route and spare or shortfall. A spliced patch shows the remote rack, cassette or module, tray and fibre number. **Fly through** follows the selected run and its spliced bundle in a separate 3D view. When the Outgoing socket has a recorded cross-patch, the camera follows it over the spools to the Incoming tray. The caption includes the tray socket and, where labelled, the spine fibre. Pause, scrub or replay the route. Playback starts paused if your browser prefers reduced motion. Closing the flight restores your original view. Press Escape or close the card to dismiss it.

Incoming-to-Outgoing patches rise along the outside channels, loop over the top centre ODF spool and descend directly to the opposite port. Inter-rack fibre follows the shortest route between nearby runway exits. Ethernet and new links without a runway use an estimated direct overhead span. Estimates exclude storage loops and routing obstacles outside the runway. Moving equipment or changing the runway recalculates the path. Missing devices stay disconnected until you repair or remove the link.

Open **Layers** in 3D to hide racks, devices or cables independently. In the room you can also hide cable managers, the fibre runway and the floor and walls. Turn off the hardware to see just the wiring. **Cables** toggles the selected cable types together. Choose any combination of **Fibre** (including bundles), **Copper** (Ethernet) and **Power** (including battery jumpers). **Show all** restores all layers and types. Your browser remembers separate choices for rack and room views. Hidden connections still occupy their ports. Tracing one reveals its type.

The runway has a separate visibility control. **Labels** controls floating device names and room badges. The browser remembers this setting across racks and rooms. Named MikroTik routers, CRS326-24S+ and CRS518 switches, and UniFi gateways also show their **Device label** on the front panel, even when floating labels are off. Clear the name to remove the tape. Select a rack or zoom in to see names that would overlap in a wider view. The rack editor shows only the local part of a room link and names the other end in the sidebar.

Rack exports include local cords and device IDs. Export the room as well as its linked racks to preserve inter-rack connections. When importing, add the racks first so room references can resolve by project name.

### Optical distribution frames

Under **Add to room**, select a model from **Optical distribution frames** and choose **Add**. Check its dimensions and part number, then create two bays or link existing compatible bay projects. The floor plan reserves space for the doors even when they are removed.

Double-click a bay in Plan, Aisle or 3D to open its editor. You can also select the frame and choose **Open Incoming** (left) or **Open Outgoing** (right). The frame fixes each bay's dimensions. Removing the frame from a room keeps both bay projects. Export both bays along with the room to transfer a complete installation.

Select a chassis and open **Device settings → Edit all trays** to set tray labels, colours and connector types. Slots count up from the bottom. Each tray has 24 fibre positions or 12 duplex pairs. Paired trays share a label and have separate splice feeds.

### Cable Plan and Fibre Map

Open **Cable Plan** in a room and select an incoming cable. Trays in one Incoming bay with the same service name form a cable, even across chassis. Use tray codes such as `F 01 - 24` and `F 25 - 48` for continuous numbering.

Each row follows a single fibre through the Outgoing tray, bundle and rack module to its destination port. Click the fibre number for the full path. Search by node, fibre or port, or filter by status. **Partial** routes stop at a panel. **Broken** routes have an invalid connection. The map is read-only and updates from the fitted trays and connections.

**Fibre Map** draws the same routes as a metro diagram. Each colour follows one incoming cable. Hover over a numbered destination port to preview the full path, or select it to keep the route highlighted. Choose **View in Cable Plan** to inspect its source row. Select an incoming station to isolate its cable, or use the cable picker and search box. Unpatched fibres and incomplete paths have separate listings below the diagram.

### Simulated device lights

In the 3D room and the rack’s Colour view, blue power lamps show each fitted router supply. The simulator powers both supplies on dual-supply models even before you add power cables. A UFiber PON port lights steady white only when its patch lead reaches a rack panel, the matching strand in a 24F bundle reaches the Outgoing ODF tray, and a cross-patch joins that strand to an Incoming street fibre. UFiber uplinks stay steady white at 10G and green at 1G. Other connected optical ports show a green link and intermittent amber traffic. Hiding cables leaves the link lights on. Passive panels and spare ports stay dark.

On MikroTik models, arrows point towards the corresponding socket. The CCR2004 uses square ACT and 10G lamps above its SFP+ ports. Connected CCR2004 copper jacks have a steady green link and occasional orange flashes. On the CCR2216, CRS326-24S+ and CRS518, paired green arrows on stacked optical ports simulate traffic in each direction independently. The editor and demo sample activity 24 times a second for up to 12 flashes per second. Seeking back to the same point in a demo repeats the same flashes. Flashes pause while you move the camera and stay off when your system requests reduced motion. Power and link lights remain visible.

[Device state](public/js/core/device-state.js) lives in memory, separate from the saved design. The default source derives links from the connected endpoints and simulates activity. No live polling takes place. To use a different feed, supply a function to [monitorIndicators](public/js/render/indicators.js) that receives the store, mounted devices and resolved links. Publish a complete snapshot for each device GUID whenever its readings change. For example, this shows PSU 1 on, PSU 2 off and traffic on the second 100G port.

```js
store.ingest(item.guid, {
  supplies: [true, false],
  ports: [{bank: 'QSFP28', port: 2, link: true, activity: true}]
});
```

The first array entry represents PSU 1. Port numbers start at one within each bank. Return a `close()` method to release any subscriptions when the scene changes.

## Maintaining the equipment library

The [catalogue index](public/models/index.json) lists rack equipment under `devices` and room frames under `frame.distributionFrames`. Each model has a JSON file with a stable ID or index key. Keep site names, actual installations and layout backups outside the catalogue.

The browser generates 3D meshes from those files. For example, a device with `geometry.kind` set to `network` goes through [models.js](public/js/render/models.js) to [network.js](public/js/render/network.js). That renderer uses [parts.js](public/js/render/parts.js) to build the case, ports and rear hardware. There is no separate mesh to download.

Define each bank once in `geometry.ports`. The renderer, cable editor and indicators share the same socket layout. Set `first` to start a numbering sequence or omit it to continue the previous bank of that interface. For `copper-bank`, each X coordinate starts a block of two rows. Set `columns` and `pitch` to change the default four columns at 16.2 mm spacing.

Use `geometry.nameplate` to reserve a clear area for a device name. For example, `{"left":27,"right":159,"y":2}` centres the name on 40% of that span. Coordinates are in millimetres. Set `fraction` to adjust the width and `wordmark` to hide a matching factory label when the device has a name.

Set `geometry.portLenses` to `"round"` (the default), `"arrows"` or `"squares"`. Individual port banks can override `portLenses`. Use `geometry.verticalLabels` for legends that read upwards, with each entry in the form `[text, x, y, fontSize]` in millimetres.

To add a model using an existing shape, copy a similar file into the manufacturer’s folder, edit the dimensions and geometry, register it in the index and run `npm test`. Keep IDs stable when renaming or moving files.

For stacked optics, set `"numbering": "below"` on the bank to put both numbers under each pair. The arrows follow `topFirst`. An optional `legend` centres a caption and leader lines across the bank. Brush panels use `"kind": "brush"` and default to 19 mm solid end plates. Set `endPlate` in millimetres to change the opening for both drawing and routing.

| Where to edit | What it controls |
| --- | --- |
| Device definition | Name, dimensions in mm, occupied units, sources, power sockets, optional hardware and geometry |
| Distribution frame definition | Manufacturer, part number, bay dimensions, doors, guides and spool layout |
| [Cable managers](public/models/generic/cable-managers.json) | Available widths, hinged doors, clip-on covers and row defaults. Keep widths unique because saved rooms use them to identify managers. |
| [Fibre runway](public/models/generic/fibre-runway.json) | Channel profile, bends, joint dimensions, strut spacing, clearance and finishes |
| [Catalogue loader](public/js/core/catalog.js) | Reads definitions and resolves fitted options |
| [Rack logic](public/js/core/rack.js) and [mounting](public/js/core/mounting.js) | Validate equipment, rail positions and physical clearances |
| [Room logic](public/js/core/room.js) and [runway](public/js/core/runway.js) | Check floor placements, rows, drops and overhead clearances |
| [Shared controls](public/js/ui.js) and [rack panels](public/js/editor/rack-panel.js) | Format dimensions, manage full screen and display equipment options |
| [Renderer dispatch](public/js/render/models.js) and [render/](public/js/render/) | Cache geometry and draw shared components. Add a renderer for a new kind of shape. |

The origin is the centre of the front mounting plane. Looking at the front, positive X points right and positive Y points up. The chassis extends towards negative Z. Socket positions are X coordinates in that same frame. Network port banks list their X coordinates from the front. Printed labels use `[text, x, y, fontSize, bold, colour]`, with the final two fields optional.

Network devices and servers share `geometry.ports`. Set `rearPorts` to `true` for a rear bank. Measure `rearPanelInset` forwards from the back of the enclosure, including any protruding handles in the overall depth. The renderer and cable editor use the same recessed plane. The [PowerEdge R760](public/models/dell/poweredge-r760.json) shows how to combine a named copper management jack with numbered optical cages. List the X coordinates in port order, even when the rear view reverses them.

Serve `public/` directly during development. To reduce HTTP requests in production, create a packed index in a **separate deployment directory**. In that directory this single file can replace the entire source catalogue. Rebuild it after editing any model.

```sh
mkdir -p dist/models
node scripts/pack-models.js > dist/models/index.json
```

Active equipment models use product dimensions and reference photos. Fine details and connector positions are approximate. The fit check covers the chassis only. Allow additional space for handles, connectors and cable bends. Cable lengths are estimates. The planner does not simulate electrical loads.

Run `node --test tests/*.test.js` to check placement and layout validation. See [LICENSE](LICENSE) and [Three.js licensing](public/vendor/LICENSE).
