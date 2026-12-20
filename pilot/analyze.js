#!/usr/bin/env node
/*
 * Summarises pilot results from a CSV with the columns:
 *   participant,pre,post,notes
 * Usage: node pilot/analyze.js pilot/results.csv
 */
const fs = require('fs');
const file = process.argv[2] || 'pilot/results.csv';
if (!fs.existsSync(file)) {
  console.error('No file at ' + file + '. Copy pilot/results-template.csv first.');
  process.exit(1);
}
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l.trim());
const header = lines.shift().split(',').map(h => h.trim().toLowerCase());
const preAt = header.indexOf('pre');
const postAt = header.indexOf('post');
if (preAt < 0 || postAt < 0) {
  console.error('CSV needs "pre" and "post" columns.');
  process.exit(1);
}
const rows = lines.map(l => l.split(',')).map(cells => ({
  who: (cells[0] || '').trim(),
  pre: Number(cells[preAt]),
  post: Number(cells[postAt])
})).filter(r => r.who && Number.isFinite(r.pre) && Number.isFinite(r.post));
if (!rows.length) {
  console.error('No complete pre/post rows yet.');
  process.exit(1);
}
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const pre = avg(rows.map(r => r.pre));
const post = avg(rows.map(r => r.post));
const gain = post - pre;
const improved = rows.filter(r => r.post > r.pre).length;
const same = rows.filter(r => r.post === r.pre).length;
const dropped = rows.filter(r => r.post < r.pre).length;
console.log('Participants      : ' + rows.length);
console.log('Average before    : ' + pre.toFixed(2) + ' / 5');
console.log('Average after     : ' + post.toFixed(2) + ' / 5');
console.log('Average gain      : ' + (gain >= 0 ? '+' : '') + gain.toFixed(2));
console.log('Improved / same / lower : ' + improved + ' / ' + same + ' / ' + dropped);
console.log('');
console.log('Slide line: "In a pilot of ' + rows.length + ' beginners, the average quiz score rose from ' + pre.toFixed(1) + ' to ' + post.toFixed(1) + ' out of 5."');
