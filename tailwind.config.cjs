// Tailwind v3, built ahead of time (Dec 19, owner + Gemini): replaces the Play CDN, which compiles styles in the
// browser on every visit and is meant for development only. Same setup the CDN had: darkMode 'class', default theme.
// Build: npm run build:css (writes assets/css/tailwind.css); checks.yml fails if the committed file is out of date.
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './stats.html', './assets/js/**/*.js'],
  theme: { extend: {} },
  plugins: []
};
