import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { SHARED_CAPTIONS_DIR } from "./shared-caption-paths";
const PROJECT_ROOT = path.resolve(__dirname, "..");
const ROOT = path.resolve(PROJECT_ROOT, "..");
const SHARED = SHARED_CAPTIONS_DIR;
const CURRENT = path.join(SHARED, "current.json");
const LOCK = path.join(SHARED, ".generate.lock");
const CONFIG = path.join(__dirname, "config", "campaign-config.json");
const ROTATION = path.join(ROOT, "campaign-state.json");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
function expected() {
  const c = JSON.parse(fs.readFileSync(CONFIG, "utf8")) as { currentCampaign: string };
  const st = JSON.parse(fs.readFileSync(ROTATION, "utf8")) as { startedOn?: string };
  return { campaign: c.currentCampaign, cycleStartedOn: st.startedOn };
}
function isReady(e: ReturnType<typeof expected>) {
  try {
    const x = JSON.parse(fs.readFileSync(CURRENT, "utf8")) as {
      campaign?: string;
      cycleStartedOn?: string;
      captions?: unknown[];
    };
    // Shared captions are reusable by campaign across all projects and runs.
    // Do not regenerate just because the schedule block's start date changed
    // or an older current.json does not contain cycleStartedOn.
    return String(x.campaign || "").trim().toLowerCase() === e.campaign.trim().toLowerCase()
      && Array.isArray(x.captions)
      && x.captions.length >= 25;
  } catch {
    return false;
  }
}
async function main() {
  fs.mkdirSync(SHARED, { recursive: true });
  const started = Date.now();
  while (true) {
    const e = expected();
    if (isReady(e)) { console.log(`[SHARED CAPTIONS] Reuse 25 captions: ${e.campaign} (campaign match; cycle ${e.cycleStartedOn} does not force regeneration)`); return; }
    try {
      if (fs.existsSync(CURRENT)) {
        try {
          const existing = JSON.parse(fs.readFileSync(CURRENT, "utf8")) as { campaign?: string; captions?: unknown[]; cycleStartedOn?: string };
          console.log(`[SHARED CAPTIONS] Existing current.json is not reusable: existing campaign=${existing.campaign || "<missing>"}, captions=${Array.isArray(existing.captions) ? existing.captions.length : 0}; expected campaign=${e.campaign}.`);
        } catch { console.log("[SHARED CAPTIONS] Existing current.json is invalid JSON; regeneration is required."); }
      } else {
        console.log(`[SHARED CAPTIONS] current.json does not exist at ${CURRENT}; generation is required.`);
      }
      fs.mkdirSync(LOCK); fs.writeFileSync(path.join(LOCK, "owner.json"), JSON.stringify({ pid: process.pid, at: new Date().toISOString() })); break; }
    catch {
      try { const st = fs.statSync(LOCK); if (Date.now() - st.mtimeMs > 60 * 60_000) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; } } catch {}
      if (Date.now() - started > 10 * 60_000) throw new Error("Đợi khóa generate caption quá 10 phút; kiểm tra project khác hoặc lock bị treo.");
      console.log("[SHARED CAPTIONS] Project khác đang generate; chờ rồi kiểm tra lại..."); await sleep(5000);
    }
  }
  try {
    const e = expected();
    if (isReady(e)) { console.log("[SHARED CAPTIONS] Project khác đã tạo xong; không generate lại."); return; }
    console.log(`[SHARED CAPTIONS] Generate 25 caption cho ${e.campaign}/${e.cycleStartedOn}...`);
    const cli = require.resolve("tsx/cli");
    const result = spawnSync(process.execPath, [cli, path.join(__dirname, "generate-captions.ts")], { cwd: ROOT, stdio: "inherit", env: process.env });
    if (result.status !== 0) throw new Error(`Generator thất bại: ${result.error?.message || result.status}`);
    if (!isReady(e)) throw new Error("Generator xong nhưng current.json chưa đúng campaign/chu kỳ hoặc chưa đủ 25 caption.");
    console.log("[SHARED CAPTIONS] Đã tạo bộ 25 caption dùng chung.");
  } finally { fs.rmSync(LOCK, { recursive: true, force: true }); }
}
main().catch(e => { console.error("[SHARED CAPTIONS ERROR]", e); process.exit(1); });
