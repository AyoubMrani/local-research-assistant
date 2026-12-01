// Take screenshots of the running dev UI with the system Edge browser.
// Usage: node scripts/screens.mjs <outDir> name=hashPath [name=hashPath ...] [--light] [--click=selector]
import { chromium } from "../app/node_modules/playwright-core/index.mjs";

const [outDir, ...rest] = process.argv.slice(2);
const light = rest.includes("--light");
const shots = rest.filter((a) => !a.startsWith("--")).map((a) => a.split("="));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
if (light) {
  await page.addInitScript(() => localStorage.setItem("phd-settings", JSON.stringify({ state: { theme: "light", accent: "blue", glass: 1, vivid: 0.7, fontScale: 1, reduceTransparency: false, reduceMotion: false }, version: 0 })));
}
for (const [name, hash] of shots) {
  await page.goto("about:blank");
  await page.goto(`http://localhost:5173/${hash ?? ""}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  for (const a of rest.filter((x) => x.startsWith(`--click-${name}=`))) {
    await page.click(a.split("=").slice(1).join("="));
    await page.waitForTimeout(1500);
  }
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log("saved", name);
}
await browser.close();
