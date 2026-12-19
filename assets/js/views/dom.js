// Tiny element builder. Text always goes in as text (never as HTML), because team and player names come from
// league data that anyone in the league can set.
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

// Selected / main-action style: Claude orange (glass.css .acc: #B85636, white text 4.75:1). The Tailwind classes are the
// same colour, so the look holds if glass.css is off (?glass=0).
export const ACC = 'acc bg-[#B85636] text-white hover:bg-[#A04628]';
