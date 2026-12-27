import fs from "node:fs";
import { SHARED_CURRENT_CAPTIONS_FILE } from "./shared-caption-paths";

type CaptionStore = { campaign?: string; generatedAt?: string; captions?: unknown[] };

// Legacy local fbpost/data/captions.json is intentionally no longer used.
// This utility only validates the one shared source; it never copies or generates captions.
function main(): void {
  if (!fs.existsSync(SHARED_CURRENT_CAPTIONS_FILE)) {
    throw new Error(`Không tìm thấy nguồn caption dùng chung: ${SHARED_CURRENT_CAPTIONS_FILE}`);
  }
  const store = JSON.parse(fs.readFileSync(SHARED_CURRENT_CAPTIONS_FILE, "utf8")) as CaptionStore;
  if (!Array.isArray(store.captions) || store.captions.length < 25) {
    throw new Error("captions/current.json phải có ít nhất 25 caption hợp lệ.");
  }
  console.log(`[SHARED CAPTIONS] OK: ${store.campaign || "unknown campaign"}; ${store.captions.length} captions`);
  console.log(`[SHARED CAPTIONS] ${SHARED_CURRENT_CAPTIONS_FILE}`);
  console.log("Không đọc/ghi fbpost/data/captions.json.");
}

try { main(); } catch (error) { console.error("[CAPTIONS VALIDATION ERROR]", error); process.exit(1); }
