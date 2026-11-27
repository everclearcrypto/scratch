import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const svg = readFileSync('public/scratch.svg', 'utf8');
const b = await chromium.launch({ channel: 'msedge' });
const pg = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await pg.setContent('<html><body style="margin:0;background:transparent">' + svg.replace('<svg ', '<svg width="1024" height="1024" ') + '</body></html>');
await pg.screenshot({ path: process.argv[2], omitBackground: true });
await b.close();
