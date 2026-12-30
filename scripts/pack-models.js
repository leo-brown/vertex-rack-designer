// Write to a staging directory, keeping the editable source index intact.
import {devices,frameSpec} from '../catalog.js';
process.stdout.write(JSON.stringify({frame:frameSpec,devices})+'\n');
