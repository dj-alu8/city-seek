// Render a local page or SVG to PNG: node tools/assets/shot.mjs <file> <out.png> [width] [height]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const [file, out, width = 1500, height = 1500] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: +width, height: +height } });
await page.goto(pathToFileURL(file).href);
await page.screenshot({ path: out });
await browser.close();
