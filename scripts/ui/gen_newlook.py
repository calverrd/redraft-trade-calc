"""Generate newlook.css for the Classic / New look switch. Run from the repo root: python3 scripts/ui/gen_newlook.py

Every rule only matches under html.nl (set by newlook.js), so Classic is untouched by construction.
Specificity is kept as low as it can be while still beating a plain Tailwind utility:
  light base rule    html:where(.nl:not(.dark)) .x            (0,1,1)  beats .x (0,1,0); loses to hover:/focus: (0,2,0)
  dark base rule     html:where(.nl.dark) .x:where(:not(...)) (0,1,1)  same
  dark variant rule  html.dark:where(.nl) .dark\\:x            (0,2,1)  beats Tailwind's .dark .dark\\:x (0,2,0);
                                                                       loses to .dark .dark\\:hover\\:y:hover (0,3,0)
Census (Dec 8): 0 elements pair a slate colour with a responsive (sm:/md:/...) colour variant of the same property,
so (0,1,1) never overrides a breakpoint colour.
"""
import re, pathlib

TW = {"50": "#f8fafc", "100": "#f1f5f9", "200": "#e2e8f0", "300": "#cbd5e1", "400": "#94a3b8", "500": "#64748b",
      "600": "#475569", "700": "#334155", "800": "#1e293b", "900": "#0f172a", "950": "#020617"}


def lin(x):
    x = max(0, min(255, x)) / 255
    return x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4


def L(r, g, b): return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b)
def lum(h): return L(int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


def shade(m):  # the hub's neutral gray: cool tint strongest mid-ramp, fading at both ends (fits #f6f7f9, #98a2ae, #0f1216)
    h = 4 * (m / 255) * (1 - m / 255)
    return [round(m - 11 * h), round(m), round(m + 13 * h)]


def neutral(target):  # the hub-tinted gray with the same relative luminance as target
    best = None
    for i in range(0, 25501):
        rgb = shade(i / 100); e = abs(L(*rgb) - target)
        if best is None or e < best[0]: best = (e, rgb)
    return "#%02x%02x%02x" % tuple(max(0, min(255, c)) for c in best[1])


SL = {k: neutral(lum(v)) for k, v in TW.items()}


def cr(a, b): la, lb = lum(a), lum(b); return (max(la, lb) + .05) / (min(la, lb) + .05)


W = "#ffffff"
WORST = max(abs(cr(SL[t], W if b == "W" else SL[b]) - cr(TW[t], W if b == "W" else TW[b])) / cr(TW[t], W if b == "W" else TW[b])
            for t in TW for b in list(TW) + ["W"])

PROP = {"bg": "background-color", "text": "color", "border": "border-color", "fill": "fill", "stroke": "stroke", "divide": "border-color"}
found = set()
for p in pathlib.Path('.').glob('*.html'):
    for m in re.finditer(r'(?<![\w-])((?:(?:dark|hover|focus|placeholder|group-hover):)*)(bg|text|border|fill|stroke|divide)-slate-(\d{2,3})(/\d{1,3})?(?![\w\[-])', p.read_text()):
        found.add(m.groups())


def esc(s): return re.sub(r'([:/\[\]#.])', r'\\\1', s)


# New look dark surfaces (Gemini mockup, Dec 8): darker and flatter than Classic. Only dark: background / border /
# divide utilities use these; every TEXT colour keeps its equal-luminance shade, so text only gains contrast (all
# dark-mode text is lighter than these surfaces). Page and card match the hub's own surfaces below.
DARK_SLATE = {"bg": {"950": "#0b0d10", "900": "#111418", "800": "#1a1e24", "700": "#22272e"},
              "border": {"800": "#1f242b", "700": "#262b33"}}
DARK_SLATE["divide"] = DARK_SLATE["border"]
# the hub's own dark hex utilities, same surfaces: page / card / inset / raised / hover / borders
HUB_DARK = {"0f1216": "#0b0d10", "171b21": "#111418", "11151a": "#0d1013", "0d1015": "#090b0e", "14181f": "#0e1115",
            "232933": "#1a1e24", "232931": "#1a1e24", "1e242d": "#171b20", "1d2229": "#161a1f", "28303d": "#1f2530",
            "2a3039": "#20252c", "2e3540": "#262b33", "3a414b": "#2f353e", "242a34": "#1b2027", "202630": "#181c22"}
HUB_BORDER = {"2a3039": "#1f242b", "232933": "#1a1e24", "232931": "#1a1e24"}   # borders get softer than same-hex fills

rules = []
# Tailwind v3's variant order (placeholder < hover < focus < dark), so equal-specificity ties among these rules
# break the same way they do in v3 rather than alphabetically.
RANK = {"placeholder": 1, "hover": 2, "group-hover": 2, "focus": 4, "dark": 8}
def vrank(pre): return sum(RANK.get(m, 0) for m in pre.split(":") if m)
for pre, prop, sh, op in sorted(found, key=lambda t: (vrank(t[0]), t[0], t[1], int(t[2]), t[3] or "")):
    h = SL[sh]
    val = h if not op else "rgb(%d %d %d / %s)" % (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), int(op[1:]) / 100)
    cls = "." + esc(f"{pre}{prop}-slate-{sh}{op or ''}")
    mods = pre.split(":")[:-1]
    state = (":hover" if "hover" in mods else "") + (":focus" if "focus" in mods else "")
    tail = ("::placeholder" if "placeholder" in mods else "") + (" > :not([hidden]) ~ :not([hidden])" if prop == "divide" else "")
    grp = ".group:hover " if "group-hover" in mods else ""
    if "dark" in mods:
        if sh in DARK_SLATE.get(prop, {}):
            d = DARK_SLATE[prop][sh]
            val = d if not op else "rgb(%d %d %d / %s)" % (int(d[1:3], 16), int(d[3:5], 16), int(d[5:7], 16), int(op[1:]) / 100)
        sels = [f"html.dark:where(.nl) {grp}{cls}{state}{tail}"]
    else:
        # the dark-mode twin of this exact utility: same modifiers, with dark: in front
        dv = ["dark:" + "".join(m + ":" for m in mods) + prop + "-"]
        # In v3, hover:/focus: (0,2,0) tie a plain dark: utility (0,2,0) and lose (dark is emitted later), so in dark
        # mode a hover/focus twin must also stand down when the element has ANY plain dark: colour for this property
        # (slate or not, e.g. dark:bg-[#171b21]). group-hover: (0,3,0) beats dark:, so it keeps its twin.
        if state and not grp: dv.append("dark:" + prop + "-")
        ex = ",".join(f'[class*="{d}"]' for d in dv)
        sels = [f"html:where(.nl:not(.dark)) {grp}{cls}{state}{tail}",
                f"html:where(.nl.dark) {grp}{cls}:where(:not({ex})){state}{tail}"]
    rules.append(",".join(sels) + f"{{{PROP[prop]}:{val}}}")

# hub hex dark utilities: html.dark:where(.nl) .dark\:bg-\[\#171b21\] (0,2,1) beats Tailwind's (0,2,0)
hub = set()
for p in pathlib.Path('.').glob('*.html'):
    for m in re.finditer(r'(?<![\w-])(dark:(?:(?:hover|focus):)*)(bg|border|divide|ring)-\[#([0-9a-f]{6})\](/\d{1,3})?(?![\w\[-])', p.read_text()):
        if m.group(3) in HUB_DARK: hub.add(m.groups())
HPROP = {"bg": "background-color", "border": "border-color", "divide": "border-color", "ring": "--tw-ring-color"}
for pre, prop, hx, op in sorted(hub, key=lambda t: (vrank(t[0]), t[0], t[1], t[2], t[3] or "")):
    h = HUB_BORDER.get(hx, HUB_DARK[hx]) if prop in ("border", "divide", "ring") else HUB_DARK[hx]
    val = h if not op else "rgb(%d %d %d / %s)" % (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), int(op[1:]) / 100)
    mods = pre.split(":")[:-1]
    state = (":hover" if "hover" in mods else "") + (":focus" if "focus" in mods else "")
    tail = " > :not([hidden]) ~ :not([hidden])" if prop == "divide" else ""
    rules.append(f"html.dark:where(.nl) .{esc(pre + prop + '-[#' + hx + ']' + (op or ''))}{state}{tail}{{{HPROP[prop]}:{val}}}")

# Cards, tables, accent (Gemini mockup look). Layout-neutral only: colour, shadow, radius, background-image.
NB = ':is([class*="border-[#e3e6eb]"],[class*="border-[#d6dbe3]"],[class*="border-slate-200"],[class*="border-slate-300"])'
CARD = f'.border:where(.bg-white):where(.rounded-xl,.rounded-2xl):where({NB})'     # neutral white cards only
THG = ':where(:not([class*="bg-"]),[class~="bg-white"],[class~="bg-slate-50"],[class~="bg-[#f6f7f9]"])'
BOLD = f"""/* ---- bold pass (Dec 8): cards, tables, accent. (0,1,2) card rules beat a utility and the slate rules above but
   lose to hover:/focus:; header tint and pressed toggles are (0,2,3)/(0,3,1) on purpose. ---- */
html:where(.nl:not(.dark)) body {CARD}{{border-color:#e9ecf0}}
html:where(.nl:not(.dark)) body {CARD}:where(:not([class*="shadow"],[class*="ring-"])){{box-shadow:0 1px 2px rgba(16,24,40,.04),0 2px 8px -2px rgba(16,24,40,.07)}}
html:where(.nl) body .rounded-xl:where(.border):where(.bg-white):where({NB}):where(:not([class*=":rounded"])){{border-radius:1rem}}
html:where(.nl) body .rounded-2xl:where(.border):where(.bg-white):where({NB}):where(:not([class*=":rounded"])){{border-radius:1.25rem}}
html:where(.nl:not(.dark)) body.bg-slate-50{{background-color:#f6f7f9}}
html.nl:not(.dark) thead th{THG}{{background-color:#f8f9fa}}
html.nl tbody>tr:where(:not([class*="hover:"])):hover>td{{background-image:linear-gradient(rgba(37,99,235,.05),rgba(37,99,235,.05))}}
html.nl.dark tbody>tr:where(:not([class*="hover:"])):hover>td{{background-image:linear-gradient(rgba(96,165,250,.07),rgba(96,165,250,.07))}}
html.nl :is(.y2-btn,.pos-btn,.odds-btn)[aria-pressed="true"]{{background-color:#2563eb;color:#fff}}
html.nl .mode-btn[aria-pressed="true"]{{background-color:#2563eb;color:#fff;border-color:#2563eb}}
html.nl th.sortable:hover,html.nl th.bm-sort:hover,html.nl th.sorted .arrow,html.nl th.bm-sort.text-sky-600{{color:#2563eb}}
html.nl.dark th.sortable:hover,html.nl.dark th.bm-sort:hover,html.nl.dark th.sorted .arrow,html.nl.dark th.bm-sort.dark\\:text-sky-400{{color:#60a5fa}}
html.nl :is(.pos-QB,.pos-RB,.pos-WR,.pos-TE,.pos-PICK){{box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 45%,transparent)}}
html.nl.dark .about-rules .about-pin,html.nl.dark .stats-tbl .st-pin{{background-color:#111418;box-shadow:inset -1px 0 #1f242b}}
html.nl.dark .stats-tbl td,html.nl.dark .stats-tbl th,html.nl.dark .about-rules td,html.nl.dark .about-rules th{{border-bottom-color:#1a1e24}}
/* ---- New look header (patch 41): My Team / Models / Weekly menus replace the tab row; phones get a bottom bar.
   The markup is in index.html, hidden by default; only these rules (all under html.nl) show it. ---- */
html.nl nav[aria-label="Primary Tabs"]{{display:none}}
html.nl #nlNav{{display:flex}}
html.nl #nlNav .nl-desk{{display:none}}
html.nl #nlNav .nl-mob{{display:flex}}
@media (min-width:768px){{html.nl #nlNav .nl-desk{{display:flex}}html.nl #nlNav .nl-mob{{display:none}}}}
html:not(.nl) :is(#nlBackdrop,#nlBar,#nlSheet,#nlPalette){{display:none!important}}
html.nl #nlBar{{height:calc(58px + env(safe-area-inset-bottom));padding-bottom:env(safe-area-inset-bottom)}}
@media (max-width:767px){{html.nl #nlBar{{display:flex}}html.nl body{{padding-bottom:calc(60px + env(safe-area-inset-bottom))}}html.nl #toast{{bottom:calc(72px + env(safe-area-inset-bottom))}}}}
html.nl .nl-sheet-panel{{padding-bottom:calc(1rem + env(safe-area-inset-bottom))}}
html.nl #nlNav .nl-trig.nl-on{{background-color:rgba(37,99,235,.09);color:#2563eb;box-shadow:inset 0 0 0 1px rgba(37,99,235,.36)}}
html.nl.dark #nlNav .nl-trig.nl-on{{background-color:rgba(96,165,250,.13);color:#60a5fa;box-shadow:inset 0 0 0 1px rgba(96,165,250,.36)}}
html.nl :is(#nlNav .nl-item,#nlSheet .nl-sitem).active{{background-color:rgba(37,99,235,.09)}}
html.nl.dark :is(#nlNav .nl-item,#nlSheet .nl-sitem).active{{background-color:rgba(96,165,250,.13)}}
html.nl :is(#nlNav .nl-item,#nlSheet .nl-sitem).active .nl-it-t{{color:#2563eb}}
html.nl.dark :is(#nlNav .nl-item,#nlSheet .nl-sitem).active .nl-it-t{{color:#60a5fa}}
html.nl #nlNav :is(.nl-pill,.nl-help).active{{background-color:#2563eb;border-color:#2563eb;color:#fff}}
html.nl #nlBar .nl-tab.nl-on{{color:#2563eb}}
html.nl.dark #nlBar .nl-tab.nl-on{{color:#60a5fa}}
html.nl #nlPalList .nl-res:is(:hover,.nl-sel){{background-color:#f3f5f7}}
html.nl.dark #nlPalList .nl-res:is(:hover,.nl-sel){{background-color:#1a1e24}}
"""

HEAD = """/* newlook.css: the "New look" restyle. GENERATED by gen_newlook.py; edit that, not this. EVERY rule only matches
   under html.nl, which newlook.js sets unless the person picks Classic (localStorage dtc_look = 'classic'), so
   Classic is unchanged. Restyle only: nothing moves.
   - Specificity is held to (0,1,1) for base rules and (0,2,1) for dark: rules via :where(), so any hover:/focus:
     utility and any page style of (0,2,1)+ still wins. Linked BEFORE each page's own <style>, so ties go to the page.
   - The embedded pages' Tailwind slate grays move onto the hub's own neutral gray, each at the SAME luminance as the
     slate shade it replaces, so every text/background contrast ratio is unchanged (max %.2f%%, 8-bit rounding). A
     base rule reaches dark mode only when the element has no dark: twin of its own.
   - Numbers in JetBrains Mono, only on LEAF elements the pages already mark as numbers (some pages put tabular-nums
     on whole rows, and tier names must not go monospace).
   - Small pills get a 1px outline in their own colour, except ones that already have a border, ring or shadow
     (box-shadow is not additive and would double up or erase those) and solid-fill pills (white or slate-950 text).
   - Dark mode (Gemini mockup): surfaces darker and flatter (page #0b0d10, card #111418, softer borders) on both
     the slate pages and the hub's hex classes; text colours unchanged, so dark-mode text only gains contrast.
   - Cards: softer border, light shadow (light mode), rounder corners. Tables: light header tint, row hover tint
     (background-image overlay, so heat-cell colours stay). Accent: pressed toggles and sort headers in hub blue.
   - Semantic colours (emerald, rose, amber, sky, violet) are left alone on purpose: they carry meaning. */
:where(html.nl) body{font-feature-settings:"tnum" 1}
:where(html.nl) :where(h1,h2,h3,summary){letter-spacing:-0.02em}
html:where(.nl) .tabular-nums:where(:not(:has(*))),html:where(.nl) .num:where(:not(:has(*))),html:where(.nl) td.tabular-nums.text-right>span:only-child:where(:not(:has(*))){font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.95em;letter-spacing:-0.01em}
html:where(.nl) :is(.rounded-full[class*="text-[10px]"],.rounded-full[class*="text-[11px]"],.rounded[class*="text-[10px]"]):where(:not([class*="border"],[class*="ring-"],[class*="shadow"],[class*="text-white"],[class*="text-slate-950"])){box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 38%%,transparent)}
html.nl #btnLook{background-color:#1d5fd1;color:#fff;--tw-ring-color:#1d5fd1}
""" % (100 * WORST)

pathlib.Path("assets/css/newlook.css").write_text(HEAD + "\n".join(rules) + "\n" + BOLD)
print(f"newlook.css: {len(rules)} slate rules, contrast max change {100 * WORST:.2f}%, ramp {SL}")
