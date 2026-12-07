---
# aiusagemcp's look and feel. Layout, type scale, spacing, heavy borders and offset shadows come from
# the Progressor / Dejafix dashboards; the colour is new: both themes are vibrant (violet, pink, orange, teal)
# rather than black-and-white, while body text stays at full strength for easy reading. 2026-12-05.
version: alpha
name: aiusagemcp
description: "A playful, colourful usage dashboard: Progressor's bold boxes and offset shadows, filled with candy-bright violet, pink, orange and teal, in a light lavender theme and a near-black dark theme where the same colours stay vivid."
colors:
  light:
    background: "#F4F0FF"      # lavender wash
    surface: "#FFFFFF"
    surface-2: "#EEE8FF"       # inputs, table header, zebra rows
    hover: "#E4DBFF"
    border: "#D6CCF5"
    border-strong: "#1E1442"   # heavy panel borders and the offset shadow
    text: "#1E1442"            # deep indigo, not black
    text-muted: "#1E1442"      # no grey text: secondary text is smaller or lighter weight, not paler
    primary: "#7C3AED"         # violet: buttons, active nav, focus ring, links
    on-primary: "#FFFFFF"
    primary-soft: "#EDE4FF"
    success: "#0F9F6E"
    warning: "#D97706"
    danger: "#E11D48"
    live: "#16A34A"
    tile:                      # KPI tiles: tinted fill + matching 2px border and shadow
      violet: { fill: "#EDE4FF", line: "#7C3AED" }
      pink:   { fill: "#FFE4F1", line: "#DB2777" }
      orange: { fill: "#FFEAD6", line: "#EA580C" }
      teal:   { fill: "#D5F7F0", line: "#0D9488" }
  dark:
    background: "#0B0B0F"      # near-black, so the colours pop
    surface: "#15151B"
    surface-2: "#1D1D25"
    hover: "#26262F"
    border: "#2E2E38"
    border-strong: "#A78BFA"   # heavy borders glow violet in the dark
    text: "#F4F4F6"
    text-muted: "#C9C9D1"
    primary: "#A78BFA"
    on-primary: "#0B0B0F"
    primary-soft: "#221B36"
    success: "#34D399"
    warning: "#FBBF24"
    danger: "#FB7185"
    live: "#4ADE80"
    tile:
      violet: { fill: "#1E1730", line: "#A78BFA" }
      pink:   { fill: "#2A1422", line: "#F472B6" }
      orange: { fill: "#2A1A10", line: "#FB923C" }
      teal:   { fill: "#0E2224", line: "#2DD4BF" }
  chart:
    light: { series-1: "#7C3AED", series-2: "#DB2777", series-3: "#EA580C", series-4: "#0D9488", series-5: "#2563EB", series-6: "#CA8A04", series-7: "#0891B2", series-8: "#65A30D" }
    dark:  { series-1: "#A78BFA", series-2: "#F472B6", series-3: "#FB923C", series-4: "#2DD4BF", series-5: "#60A5FA", series-6: "#FACC15", series-7: "#22D3EE", series-8: "#A3E635" }
    grid: { light: "#E4DBFF", dark: "#23232B" }
typography:
  family: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
  mono: 'ui-monospace, "Cascadia Code", Consolas, "SF Mono", Menlo, monospace'   # numbers in tables use tabular-nums
  sizes: { s: 12px, m: 14px, l: 16px, xl: 24px, kpi: 32px }   # four text sizes, plus one display size for KPI numbers
  weights: { body: 400, label: 600, title: 700, kpi: 800 }
  page-title: { size: 24px, weight: 700, lineHeight: 1.25, letterSpacing: -0.015em }
spacing: { s1: 4px, s2: 8px, s3: 12px, s4: 16px, s5: 24px, s6: 32px, s7: 48px }
radius: { r: 12px, r-s: 8px, pill: 999px }
borders:
  heavy: "2px solid border-strong"
  shadow: "4px 4px 0 <border-strong>; KPI tiles use their own tile line colour for border and shadow"
motion:
  ease: "cubic-bezier(.2, .7, .2, 1)"
  page-in: "rise 320ms: fade + 6px upward"
  hover-lift: "panels and tiles translate(-2px,-2px) and grow the shadow to 6px 6px on hover"
  respects: prefers-reduced-motion
---

## Layout

- **Top bar** (56px): brand mark + name, live dot (green: data fresh, amber: refreshing, red: ccusage failed),
  last-updated time, Refresh button, theme switch (System / Light / Dark segmented control).
- **Sidebar** (272px, collapsible; drawer on phones): Overview, Detailed usage, Sessions, Agents, Models, Projects.
  Active link: primary-soft fill, primary text, 600 weight.
- **Filter bar** under the page title, shared by every page: date range presets as a segmented control
  (7d, 30d, 90d, This month, All, Custom), agent and model multi-select chips, a text search. Active filters
  show as removable pills in their series colour.
- **Main** pages max 1200px wide, 32px top padding.

## Components

- **Panel**: surface fill, heavy border, 12px radius, 4px offset shadow, 16px padding, section title 14px/600.
- **KPI tile**: tile fill and line colour per metric (cost = violet, tokens = pink, sessions = orange,
  cache hit = teal); label 12px/600, value 32px/800 tabular-nums, a small delta vs the previous period.
- **Charts**: hand-drawn SVG. Stacked bars for cost over time (series = agent or model), donut for share,
  horizontal bars for rankings. 2px rounded bar tops, grid lines in chart.grid, tooltip is a small panel
  with heavy border. Never rely on colour alone: legends and tooltips name every series.
- **Table**: surface-2 sticky header, sortable headers with an arrow, zebra rows in surface-2 at 50%,
  numbers right-aligned in tabular-nums, row hover in hover. Paging at the foot; CSV export button.
- **Buttons**: primary = violet fill, white text, 8px radius; ghost = surface with border. Segmented control
  as in Progressor, the chosen segment in primary.
- **Pills / chips**: pill radius, tinted with the series colour at 18% and a 1.5px border in the full colour.

## Voice

Plain, short labels: "Cost", "Tokens", "Sessions", "Cache reads". Money as $1,234.56; tokens as 5.6M / 712K.

<!-- Copied from C:/Programming/design-md designs/product/aiusagedashboard/DESIGN.md (collection at b7edb95 plus this new file, not yet committed there). -->
