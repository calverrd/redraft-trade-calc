// Site settings that change per deployment, not per visitor.
// ESPN_WORKER_URL: the deployed worker/espn-proxy.js (empty until it's deployed; private ESPN leagues can't sync
// without it, and public ones fall back to it only if the browser blocks the direct request).
export const ESPN_WORKER_URL = '';
export const PLAYERS_URL = './data/players.json';
export const ROS_URL = './data/projections_ros.json';
export const VALUES_URL = './data/values_redraft.json';
export const NEXT_URL = './data/preseason/next_season.json';   // where each position usually goes in August, and from February our own order of the coming drafts (scripts/preseason/next_season.py)
export const USAGE_URL = './data/usage.json';
export const KDST_URL = './data/kdst.json';
export const WEEK_PROJ_URL = './data/proj.json';      // next week's matchup projections (scripts/proj/build_proj.py)
export const SLEEPER_WEEK_URL = './data/sleeper_week.json';   // Sleeper's stat lines for this week and next (scripts/proj/build_sleeper_week.py)
export const DEPTH_URL = './data/depth.json';          // injury tags (scripts/build_redraft_data.py)
export const DEPTH_CHART_URL = './data/depth-chart.json';
export const LINES_URL = './data/lines.json';          // betting lines (scripts/proj/build_lines.py)
export const statsUrl = season => `./data/stats/${season}.json`;   // the season's box scores (scripts/build_stats.py)
export const kdstStatsUrl = season => `./data/stats/kdst-${season}.json`;   // its kicker and defense rows alone (scripts/slim_stats.py)
export const EDGES_URL = './data/edges.json';          // Schedule Edge for the weeks left (scripts/build_edges.mjs)
