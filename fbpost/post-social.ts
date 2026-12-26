import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { loadSocialConfig, rootPath } from "./social/config";
import { uploadImageToCloudinary } from "./social/cloudinary";
import { getInstagramPostPermalink, publishInstagramCarousel } from "./social/instagram";
import { getThreadsPostPermalink, publishThreadsCarousel } from "./social/threads";
import { PlatformResult, SocialBatch, SocialRunState } from "./social/types";

const BATCH_FILE = rootPath("data", "social-current-post.json");
const STATE_FILE = rootPath("data", "social-posting-state.json");
const LOG_DIR = rootPath("logs");

function readJson<T>(file: string): T {
  if (!fs.existsSync(file)) throw new Error(`Không tìm thấy file: ${file}`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}
function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(temp, file);
}
function batchKey(batch: SocialBatch): string {
  return `dao-banh-quy__${batch.campaign}__${batch.createdAt}`;
}

/**
 * Đảo Bánh Quy caption structure:
 * 🇻🇳 Vietnamese body
 *
 * 🇺🇸 English body
 *
 * hashtags
 *
 * --------------------------------------------
 * Brand/contact/address footer
 *
 * Instagram/Threads receive Vietnamese body + Vietnamese hashtags + full contact footer.
 * Facebook caption is not changed.
 */
const VI_HASHTAGS = new Set([
  "#QuaTet", "#BanhQuyTet", "#BanhQuyNgayTet", "#BanhTet",
  "#HopBanhTet", "#BanhQuyHandmade", "#BanhQuyIcing",
  "#TrangTriBanhQuy", "#TetNguyenDan", "#TetCoTruyen",
  "#ChucMungNamMoi", "#DaoBanhQuy", "#ChuyenNgayTet",
  "#ChucTet", "#LiXi", "#VanHoaTet"
]);

export function buildDaoVietnameseCaption(fullCaption: string, content?: string, hashtags?: string[]): string {
  const full = (fullCaption || content || "").trim();
  if (!full) return "";

  const footerSeparator = /\n\s*-{5,}\s*\n/u;
  const footerMatch = full.match(footerSeparator);
  const beforeFooter = footerMatch ? full.slice(0, footerMatch.index).trim() : full;
  const contactFooter = footerMatch ? full.slice(footerMatch.index! + footerMatch[0].length).trim() : "";

  const vietnameseBody = beforeFooter
    .split(/\n\s*🇺🇸/u)[0]
    .replace(/^🇻🇳\s*/u, "")
    .trim();

  const rawTags = hashtags?.length
    ? hashtags
    : [...beforeFooter.matchAll(/#[\p{L}\p{N}_]+/gu)].map(match => match[0]);
  const vietnameseTags = [...new Set(rawTags.filter(tag => VI_HASHTAGS.has(tag)))];

  return [vietnameseBody, vietnameseTags.join(" "), contactFooter]
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

function resolveBatchImage(filePath: string, campaign: string): string | null {
  if (fs.existsSync(filePath)) return path.resolve(filePath);
  const campaignFile = rootPath("campaigns", `${campaign}.json`);
  if (!fs.existsSync(campaignFile)) return null;
  try {
    const config = JSON.parse(fs.readFileSync(campaignFile, "utf8")) as { imageFolder?: string };
    const folder = config.imageFolder?.trim();
    if (!folder || !fs.existsSync(folder)) return null;
    const basename = path.basename(filePath) || path.win32.basename(filePath);
    const exact = path.join(folder, basename);
    if (fs.existsSync(exact) && fs.statSync(exact).isFile()) return path.resolve(exact);
    const match = fs.readdirSync(folder, { withFileTypes: true })
      .find(entry => entry.isFile() && entry.name.toLocaleLowerCase() === basename.toLocaleLowerCase());
    return match ? path.resolve(folder, match.name) : null;
  } catch { return null; }
}

function getCampaignImageFiles(campaign: string): string[] {
  const campaignFile = rootPath("campaigns", `${campaign}.json`);
  if (!fs.existsSync(campaignFile)) return [];
  try {
    const config = JSON.parse(fs.readFileSync(campaignFile, "utf8")) as { imageFolder?: string };
    const folder = config.imageFolder?.trim();
    if (!folder || !fs.existsSync(folder)) return [];
    const allowed = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
    return fs.readdirSync(folder, { withFileTypes: true })
      .filter(entry => entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase()))
      .map(entry => path.resolve(folder, entry.name));
  } catch { return []; }
}

function result(status: PlatformResult["status"], error?: unknown, postId?: string, permalink?: string): PlatformResult {
  return {
    status,
    ...(postId ? { postId } : {}),
    ...(permalink ? { permalink } : {}),
    ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}),
    ...(status === "posted" ? { completedAt: new Date().toISOString() } : {}),
  };
}

async function main(): Promise<void> {
  if (!fs.existsSync(BATCH_FILE)) {
    throw new Error("Chưa có social-current-post.json. Hãy chạy run-personal-profile-3-posts.bat để đăng Facebook Page và tạo batch social.");
  }
  const batch = readJson<SocialBatch>(BATCH_FILE);
  if (!batch.posts?.length) throw new Error("social-current-post.json không có bài.");
  const source = batch.posts[0];
  const caption = source.caption?.fullCaption || source.caption?.content || "";
  const socialCaption = buildDaoVietnameseCaption(caption, source.caption?.content, (source.caption as any)?.hashtags);
  if (!socialCaption) throw new Error("Không tạo được caption tiếng Việt cho Instagram/Threads.");
  if (!source.images?.length) throw new Error("Bài social không có ảnh.");

  const resolved = source.images.map(image => ({ original: image, resolved: resolveBatchImage(image, batch.campaign) }));
  const missing = resolved.filter(item => !item.resolved);
  const imageFiles = resolved.filter((item): item is { original: string; resolved: string } => Boolean(item.resolved)).map(item => item.resolved);

  if (missing.length) {
    const used = new Set(imageFiles.map(file => path.resolve(file).toLocaleLowerCase()));
    const alternatives = getCampaignImageFiles(batch.campaign).filter(file => !used.has(path.resolve(file).toLocaleLowerCase()));
    for (let i = alternatives.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [alternatives[i], alternatives[j]] = [alternatives[j], alternatives[i]];
    }
    const replacements = alternatives.slice(0, missing.length);
    if (replacements.length < missing.length) {
      throw new Error(`Thiếu ${missing.length} ảnh và folder campaign chỉ có ${replacements.length} ảnh thay thế. Chưa upload/đăng gì.`);
    }
    for (let i = 0; i < replacements.length; i++) {
      const slot = resolved.findIndex(item => item.original === missing[i].original);
      if (slot >= 0) imageFiles.splice(slot, 0, replacements[i]);
      console.warn(`⚠️ Ảnh cũ không còn tồn tại, thay ảnh cùng campaign: ${path.basename(missing[i].original)} → ${path.basename(replacements[i])}`);
    }
  }
  if (imageFiles.length !== source.images.length) throw new Error(`Chuẩn bị ảnh không đủ: ${imageFiles.length}/${source.images.length}.`);

  const config = loadSocialConfig(batch.campaign);
  if (config.enabled === false) { console.log("Social publishing đang tắt."); return; }

  const key = batchKey(batch);
  let states: SocialRunState[] = [];
  if (fs.existsSync(STATE_FILE)) {
    const saved = readJson<unknown>(STATE_FILE);
    if (Array.isArray(saved)) states = saved as SocialRunState[];
  }
  let state = states.find(item => item.batchKey === key);
  if (!state) {
    state = { batchKey: key, campaign: batch.campaign, createdAt: batch.createdAt, instagram: result("skipped"), threads: result("skipped") };
    states.push(state);
  }
  const save = () => writeJson(STATE_FILE, states.slice(-300));
  const instagramEnabled = config.instagram?.enabled !== false;
  const threadsEnabled = config.threads?.enabled !== false;
  if (!instagramEnabled && !threadsEnabled) { console.log("Instagram và Threads đều tắt."); return; }

  console.log(`\nĐẢO BÁNH QUY SOCIAL | ${batch.campaignName} | ${key}`);
  console.log(`Nguồn: Facebook Page vừa đăng; ${imageFiles.length} ảnh; caption tiếng Việt + hashtag Việt + footer liên hệ.`);
  console.log(`Folder ảnh campaign: ${getCampaignImageFiles(batch.campaign).length} ảnh hợp lệ.`);
  let imageUrls: string[] | null = null;
  const getImageUrls = async (): Promise<string[]> => {
    if (imageUrls) return imageUrls;
    const urls: string[] = [];
    for (let i = 0; i < imageFiles.length; i++) {
      console.log(`Cloudinary: xử lý ảnh ${i + 1}/${imageFiles.length} (${path.basename(imageFiles[i])})...`);
      urls.push(await uploadImageToCloudinary(imageFiles[i]));
    }
    if (urls.length !== imageFiles.length) throw new Error(`Cloudinary trả về ${urls.length}/${imageFiles.length} URL; dừng đăng.`);
    imageUrls = urls;
    return urls;
  };

  if (instagramEnabled && state.instagram.status !== "posted") {
    try {
      const id = await publishInstagramCarousel(await getImageUrls(), socialCaption + (config.instagram?.captionSuffix || ""));
      state.instagram = result("posted", undefined, id); save();
      console.log(`✅ Instagram API xác nhận đã đăng: ${id}`);
      try {
        const permalink = await getInstagramPostPermalink(id);
        if (permalink) { state.instagram = result("posted", undefined, id, permalink); save(); console.log(`🔗 Instagram: ${permalink}`); }
      } catch (error) { console.warn(`⚠️ Đã đăng Instagram; không lấy được permalink, không retry: ${error instanceof Error ? error.message : String(error)}`); }
    } catch (error) {
      state.instagram = result("failed", error); console.error(`❌ Instagram: ${state.instagram.error}`);
    }
    save();
  } else if (instagramEnabled) console.log(`⏭️ Instagram đã đăng batch này (${state.instagram.postId || "đã có trạng thái posted"}); bỏ qua.`);

  if (threadsEnabled && state.threads.status !== "posted") {
    try {
      const id = await publishThreadsCarousel(await getImageUrls(), socialCaption + (config.threads?.captionSuffix || ""), config.threads?.topicTag);
      state.threads = result("posted", undefined, id); save();
      console.log(`✅ Threads API xác nhận đã đăng: ${id}`);
      try {
        const permalink = await getThreadsPostPermalink(id);
        if (permalink) { state.threads = result("posted", undefined, id, permalink); save(); console.log(`🔗 Threads: ${permalink}`); }
      } catch (error) { console.warn(`⚠️ Đã đăng Threads; không lấy được permalink, không retry: ${error instanceof Error ? error.message : String(error)}`); }
    } catch (error) {
      state.threads = result("failed", error); console.error(`❌ Threads: ${state.threads.error}`);
    }
    save();
  } else if (threadsEnabled) console.log(`⏭️ Threads đã đăng batch này (${state.threads.postId || "đã có trạng thái posted"}); bỏ qua.`);

  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.appendFileSync(path.join(LOG_DIR, "social-publishing.log"),
    `${new Date().toISOString()} ${key} Instagram=${state.instagram.status} Threads=${state.threads.status}\n`, "utf8");
  console.log("\nKẾT QUẢ SOCIAL:");
  console.log(`Instagram: ${state.instagram.status}${state.instagram.error ? ` — ${state.instagram.error}` : ""}`);
  console.log(`Threads: ${state.threads.status}${state.threads.error ? ` — ${state.threads.error}` : ""}`);
  if (state.instagram.status === "failed" || state.threads.status === "failed") {
    console.log("Có nền tảng lỗi. Chạy run-social-post.bat để chỉ retry nền tảng chưa thành công.");
  }
}
main().catch(error => { console.error("\nSOCIAL PUBLISHER FATAL ERROR:\n", error); process.exit(1); });
