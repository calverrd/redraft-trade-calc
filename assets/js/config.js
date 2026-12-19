// Site settings that change per deployment, not per visitor.
// ESPN_WORKER_URL: the deployed worker/espn-proxy.js (empty until it's deployed; private ESPN leagues can't sync
// without it, and public ones fall back to it only if the browser blocks the direct request).
export const ESPN_WORKER_URL = '';
export const PLAYERS_URL = './data/players.json';
export const ROS_URL = './data/projections_ros.json';
export const VALUES_URL = './data/values_redraft.json';
export const USAGE_URL = './data/usage.json';
export const KDST_URL = './data/kdst.json';
