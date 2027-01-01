import {setupCableFilter} from './cable-filter.js';
import {svg,pressed,setPressed} from './ui.js';

// Shared 24-unit line icons keep the rack, room and read-only views consistent.
const icons={
  iso:'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10',
  front:'M4 3h16v18H4z M4 9h16M4 15h16 M7 6h2m-2 6h2m-2 6h2',
  rear:'M4 3h16v18H4z M4 12h16 M8 6v3m4-3v3m4-3v3M8 15v3m4-3v3m4-3v3',
  aisle:'M2 3l6 3v12l-6 3zM22 3l-6 3v12l6 3zM8 6h8M8 18h8M2 9l6 1m8 0 6-1M2 15l6-1m8 0 6 1',
  plan:'M3 3h18v18H3z M3 10h9V3m4 18v-7h5M8 10v5',
  metro:'M3 18h3l9-12h6M3 6h3l9 12h6M2 4h4v4H2zM18 16h4v4h-4z',
  fibres:'M3 4h5v5H3zM16 15h5v5h-5zM16 4h5v5h-5zM8 6.5h8M11 6.5v8a3 3 0 0 0 3 3h2',
  connections:'M3 4h18v16H3z M3 9h18M3 14h18M10 4v16',
  colour:'M12 3a9 9 0 1 0 0 18c4 0-1-6 4-6h2c6 0 3-12-6-12z M7 12h.5M9 8h.5M14 7h.5M17 10h.5',
  shaded:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18m3-16v14m3-13v12',
  wireframe:'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M3 17l9-5 9 5M12 2v20',
  grid:'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
  lights:'M8.5 16c0-3-3.5-3.5-3.5-8a7 7 0 0 1 14 0c0 4.5-3.5 5-3.5 8zM9 19h6m-5 3h4',
  moon:'M21.3 14A9.7 9.7 0 0 1 10 2.7 9.7 9.7 0 1 0 21.3 14z',
  labels:'M3 4h9l9 9-8 8-10-10z M8 8a1 1 0 1 0 .01 0z',
  cables:'M4 3v4m4-4v4M3 7h6v3a3 3 0 0 1-6 0zM6 13v2a6 6 0 0 0 12 0v-2M15 7h6v3a3 3 0 0 1-6 0zM16 3v4m4-4v4',
  video:'M2 5h13v14H2z M15 10l7-4v12l-7-4z',
  fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
  expand:'M4 10V4h6M4 4l6 6m10 4v6h-6m6 0-6-6M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6',
  collapse:'M10 4v6H4m6 0L3 3m11 17v-6h6m-6 0 7 7M14 4v6h6m-6 0 7-7M4 14h6v6m0-6-7 7'
};

// Preserve the native button name for keyboard users and compact toolbars.
export function setupToolbars() {
  for (const button of document.querySelectorAll('.toolbar button')) {
    const {icon,view,room,style}=button.dataset;
    const key=icon||view||room||style;
    const image=svg('svg',{'aria-hidden':'true',viewBox:'0 0 24 24'});
    image.append(svg('path',{d:icons[key]}));
    const alternate={expand:'collapse',lights:'moon'}[key];
    if (alternate) image.append(svg('path',{d:icons[alternate]}));
    const label=document.createElement('span');
    label.textContent=button.title=button.textContent;
    button.replaceChildren(image,label);
    // Toggle before the editor or viewer reads the new state on click.
    if (button.hasAttribute('data-toggle'))
      button.addEventListener('click',()=>setPressed(button,!pressed(button)));
    if (key==='cables') setupCableFilter(button);
  }
}
