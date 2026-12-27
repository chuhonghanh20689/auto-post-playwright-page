import { chromium, BrowserContext, Locator, Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { SHARED_CURRENT_CAPTIONS_FILE } from "./shared-caption-paths";

const FILE_VERSION = "PAGE_POST_V7_GLOBAL_NOT_NOW_DETECTION";

type Caption = {
  keyword: string;
  content: string;
  hashtags: string[];
  fullCaption: string;
};

type SavedCaptions = {
  campaign: string;
  generatedAt: string;
  captions: Caption[];
};

type Campaign = {
  name: string;
  imageFolder: string;
  imageCount?: number;
  randomImages?: boolean;
  mainKeyword: string;
  primaryKeywords?: string[];
  productKeywords?: string[];
  audienceKeywords?: string[];
  angles?: string[];
  hashtags?: string[];
  secondaryOccasions?: string[];
  instruction?: string;
};

type PagePostingState = {
  campaign: string;
  nextCaptionIndex: number;
};

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const CAMPAIGNS_DIR = process.env.SHARED_CAMPAIGNS_DIR?.trim() || path.resolve(ROOT, "..", "..", "campaigns");

const CAPTIONS_FILE = SHARED_CURRENT_CAPTIONS_FILE;
const STATE_FILE = path.join(
  DATA_DIR,
  "page-posting-state.json"
);

const CAMPAIGN_CONFIG_FILE = path.join(
  ROOT,
  "config",
  "campaign-config.json"
);
const TEST_MODE = false;
const ACTION_TIMEOUT = 15_000;

/*
 * Cùng profile Facebook đang dùng cho project hiện tại.
 * Không tạo profile/login mới.
 */
const PROFILE_DIR = path.join(
  ROOT,
  ".browser-profile"
);

function readJson<T>(file: string): T {
  if (!fs.existsSync(file)) {
    throw new Error(`Không tìm thấy file:\n${file}`);
  }

  return JSON.parse(
    fs.readFileSync(file, "utf8")
  ) as T;
}

function writeJson(
  file: string,
  data: unknown
): void {
  fs.writeFileSync(
    file,
    JSON.stringify(data, null, 2),
    "utf8"
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}



function shuffle<T>(array: T[]): T[] {
  const result = [...array];

  for (
    let i = result.length - 1;
    i > 0;
    i--
  ) {
    const j =
      Math.floor(
        Math.random() * (i + 1)
      );

    [result[i], result[j]] =
      [result[j], result[i]];
  }

  return result;
}

function getCurrentCampaignName(): string {
  const config =
    readJson<{
      currentCampaign?: string;
      campaign?: string;
      current?: string;
    }>(CAMPAIGN_CONFIG_FILE);

  const campaignName =
    config.currentCampaign ??
    config.campaign ??
    config.current;

  if (
    typeof campaignName === "string" &&
    campaignName.trim()
  ) {
    return campaignName.trim();
  }

  throw new Error(
    "Không xác định được currentCampaign trong campaign-config.json."
  );
}

function loadCampaign(
  campaignName: string
): Campaign {
  const file = path.join(
    CAMPAIGNS_DIR,
    `${campaignName}.json`
  );

  if (!fs.existsSync(file)) {
    throw new Error(
      `Không tìm thấy campaign:\n${file}`
    );
  }

  return readJson<Campaign>(file);
}

function getImages(
  imageFolder: string
): string[] {
  if (!fs.existsSync(imageFolder)) {
    throw new Error(
      `Không tìm thấy imageFolder:\n${imageFolder}`
    );
  }

  const allowedExtensions =
    new Set([
      ".jpg",
      ".jpeg",
      ".png",
      ".webp",
      ".bmp"
    ]);

  const files =
    fs
      .readdirSync(imageFolder)
      .filter((file) =>
        allowedExtensions.has(
          path.extname(file).toLowerCase()
        )
      )
      .map((file) =>
        path.join(
          imageFolder,
          file
        )
      );

  if (files.length === 0) {
    throw new Error(
      `Không có ảnh hợp lệ trong:\n${imageFolder}`
    );
  }

  return files;
}

function loadState(
  campaignName: string
): PagePostingState {
  if (!fs.existsSync(STATE_FILE)) {
    const initialState: PagePostingState = {
      campaign: campaignName,
      nextCaptionIndex: 0
    };

    writeJson(
      STATE_FILE,
      initialState
    );

    return initialState;
  }

  const state =
    readJson<PagePostingState>(
      STATE_FILE
    );

  /*
   * Campaign đổi:
   * reset vòng caption về đầu.
   */
  if (
    state.campaign !==
    campaignName
  ) {
    console.log(
      `🔄 Campaign đổi: ${state.campaign || "(trống)"} → ${campaignName}`
    );

    state.campaign =
      campaignName;
    state.nextCaptionIndex = 0;

    writeJson(
      STATE_FILE,
      state
    );

    return state;
  }

  return state;
}

async function waitForFacebook(
  page: Page
): Promise<void> {
  const url =
    page.url().toLowerCase();

  if (
    url.includes("/login") ||
    url.includes("/checkpoint") ||
    url.includes("/two_step_verification")
  ) {
    throw new Error(
      "Facebook chưa ở trạng thái đăng nhập ổn định."
    );
  }

  await page.waitForTimeout(1_500);
}

async function findVisibleText(
  page: Page,
  patterns: RegExp[]
): Promise<Locator | null> {
  for (const pattern of patterns) {
    const locator =
      page.getByText(pattern).last();

    if (
      await locator
        .isVisible()
        .catch(() => false)
    ) {
      return locator;
    }
  }

  return null;
}

/* ============================================================
   FACEBOOK PAGE COMPOSER
============================================================ */

async function getComposerDialog(
  page: Page
): Promise<Locator | null> {
  /*
   * Facebook có thể có nhiều [role="dialog"] cùng lúc.
   * Không lấy dialog visible cuối cùng một cách mù quáng vì có thể
   * đó là popup khác. Ưu tiên dialog thật sự chứa ô nhập bài viết
   * hoặc tiêu đề Create post.
   */
  const dialogs = page.locator('[role="dialog"]');
  const count = await dialogs.count();

  const composerTexts = [
    "Create a post",
    "Tạo bài viết",
    "What's on your mind?",
    "Bạn đang nghĩ gì"
  ];

  for (let i = count - 1; i >= 0; i--) {
    const dialog = dialogs.nth(i);

    if (!(await dialog.isVisible().catch(() => false))) {
      continue;
    }

    const hasTextbox =
      await dialog
        .locator(
          '[contenteditable="true"], [role="textbox"], textarea'
        )
        .count()
        .catch(() => 0);

    if (hasTextbox > 0) {
      return dialog;
    }

    const text =
      await dialog
        .innerText()
        .catch(() => "");

    if (
      composerTexts.some((value) =>
        text.includes(value)
      )
    ) {
      return dialog;
    }
  }

  return null;
}

async function findComposer(
  page: Page
): Promise<Locator | null> {
  /*
   * Chỉ tìm composer ở trang Page khi CHƯA có dialog.
   * Nếu dialog đã mở thì tuyệt đối không click lại composer
   * phía sau, vì Facebook có thể re-render toàn bộ trang.
   */
  const existingDialog =
    await getComposerDialog(page);

  if (existingDialog) {
    return existingDialog;
  }

  const exactTexts = [
    "Write something...",
    "Create a post",
    "Tạo bài viết",
    "Bạn đang nghĩ gì",
    "What's on your mind?"
  ];

  for (const text of exactTexts) {
    const locator =
      page
        .getByText(
          text,
          { exact: true }
        )
        .last();

    if (
      await locator
        .isVisible()
        .catch(() => false)
    ) {
      return locator;
    }
  }

  const selectors = [
    '[aria-label*="Create a post"]',
    '[aria-label*="Tạo bài viết"]',
    '[aria-label*="Bạn đang nghĩ gì"]',
    '[aria-label*="What\'s on your mind"]',
    '[role="button"]:has-text("Write something")',
    '[role="button"]:has-text("What\'s on your mind")',
    '[role="button"]:has-text("Bạn đang nghĩ gì")'
  ];

  for (const selector of selectors) {
    const locator =
      page
        .locator(selector)
        .last();

    if (
      await locator
        .isVisible()
        .catch(() => false)
    ) {
      return locator;
    }
  }

  return null;
}

async function openComposer(
  page: Page
): Promise<void> {
  /*
   * Nếu Facebook đã mở composer rồi thì dùng luôn.
   * Không click thêm lần nữa.
   */
  const existingDialog =
    await getComposerDialog(page);

  if (existingDialog) {
    console.log("✅ Composer đã mở sẵn.");
    return;
  }

  const composer =
    await findComposer(page);

  if (!composer) {
    throw new Error(
      "Không tìm thấy ô tạo bài viết trên Facebook Page."
    );
  }

  await composer.click({
    timeout: ACTION_TIMEOUT
  });

  /*
   * Chờ đúng modal Create post xuất hiện.
   * Không dựa vào timeout cố định 1.5s.
   */
  const deadline =
    Date.now() + 15_000;

  while (Date.now() < deadline) {
    const dialog =
      await getComposerDialog(page);

    if (dialog) {
      console.log("✅ Create post composer đã mở.");
      await page.waitForTimeout(700);
      return;
    }

    await page.waitForTimeout(300);
  }

  throw new Error(
    "Facebook đã click composer nhưng không mở Create post dialog."
  );
}

async function findPostTextbox(
  page: Page
): Promise<Locator | null> {
  /*
   * Ưu tiên textbox nằm trong Create post dialog.
   */
  const dialog =
    await getComposerDialog(page);

  const selectors = [
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
    'div[role="textbox"]',
    'textarea',
    '[aria-label*="What\'s on your mind"]',
    '[aria-label*="Bạn đang nghĩ gì"]'
  ];

  if (dialog) {
    for (const selector of selectors) {
      const locators =
        dialog.locator(selector);

      const count =
        await locators.count().catch(() => 0);

      for (let i = count - 1; i >= 0; i--) {
        const locator = locators.nth(i);

        if (
          await locator
            .isVisible()
            .catch(() => false)
        ) {
          return locator;
        }
      }
    }
  }

  /*
   * Fallback quan trọng:
   * Một số phiên bản Facebook render ô nhập caption bên ngoài
   * [role="dialog"], dù modal Create post vẫn đang hiển thị.
   */
  for (const selector of selectors) {
    const locators =
      page.locator(selector);

    const count =
      await locators.count().catch(() => 0);

    for (let i = count - 1; i >= 0; i--) {
      const locator = locators.nth(i);

      if (
        await locator
          .isVisible()
          .catch(() => false)
      ) {
        return locator;
      }
    }
  }

  return null;
}

async function fillCaption(
  page: Page,
  caption: string
): Promise<void> {
  const textbox =
    await findPostTextbox(page);

  if (!textbox) {
    /*
     * Chờ thêm một chút vì Facebook đôi khi render modal trước,
     * rồi mới mount contenteditable.
     */
    const deadline = Date.now() + 8_000;

    while (Date.now() < deadline) {
      await page.waitForTimeout(500);

      const retryTextbox =
        await findPostTextbox(page);

      if (retryTextbox) {
        await retryTextbox.click();
        await retryTextbox.fill(caption);
        await page.waitForTimeout(700);
        return;
      }
    }

    throw new Error(
      "Không tìm thấy ô nhập caption trong Create post dialog."
    );
  }

  await textbox.click();
  await textbox.fill(caption);

  await page.waitForTimeout(700);
}

/*
 * Facebook có thể mở popup gợi ý sau khi nhập caption.
 * Đóng popup trước khi tìm Photo/video.
 */
async function dismissComposerSuggestions(
  page: Page,
  waitForMs = 1_500
): Promise<void> {
  // The CTA suggestion is not consistently exposed as [role=dialog].
  // Detect it from the page text, then target the visible "Not now" label
  // globally so Facebook's changing dialog wrappers do not break the click.
  const deadline = Date.now() + waitForMs;

  while (Date.now() < deadline) {
    const bodyText = (await page.locator("body").innerText().catch(() => ""))
      .toLowerCase();

    const isKnownCtaSuggestion =
      /speak (?:to|with) people directly/i.test(bodyText) &&
      /add button/i.test(bodyText) &&
      /not now/i.test(bodyText);

    if (!isKnownCtaSuggestion) {
      await page.waitForTimeout(300);
      continue;
    }

    console.log(
      "ℹ️ Đã nhận diện popup 'Speak to/with people directly'; đang click Not now..."
    );

    const notNowCandidates = [
      page.getByText("Not now", { exact: true }).last(),
      page.getByRole("button", { name: /^Not now$/i }).last(),
      page.locator('[role="button"]').filter({
        hasText: /^Not now$/i
      }).last()
    ];

    let clicked = false;
    for (const candidate of notNowCandidates) {
      if (!(await candidate.isVisible().catch(() => false))) continue;

      try {
        await candidate.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => {});
        await candidate.click({
          timeout: 4_000,
          force: true
        });
        clicked = true;
        break;
      } catch {
        // Try the next global locator variant.
      }
    }

    if (clicked) {
      // Confirm that the CTA dialog disappeared, not merely that click returned.
      const closeDeadline = Date.now() + 4_000;
      while (Date.now() < closeDeadline) {
        const remainingText = (
          await page.locator("body").innerText().catch(() => "")
        ).toLowerCase();

        const popupStillPresent =
          /speak (?:to|with) people directly/i.test(remainingText) &&
          /add button/i.test(remainingText) &&
          /not now/i.test(remainingText);

        if (!popupStillPresent) {
          console.log("✅ Đã click Not now và popup CTA đã đóng.");
          return;
        }
        await page.waitForTimeout(250);
      }
    }

    // Fallback only after identifying the exact CTA popup.
    const closeCandidates = [
      page.getByRole("button", { name: /close/i }).last(),
      page.locator('[aria-label="Close"]').last(),
      page.locator('[aria-label="Close dialog"]').last(),
      page.locator('[aria-label*="Đóng"]').last()
    ];

    for (const close of closeCandidates) {
      if (!(await close.isVisible().catch(() => false))) continue;
      try {
        await close.click({ timeout: 2_500, force: true });
        await page.waitForTimeout(500);
        const afterClose = (
          await page.locator("body").innerText().catch(() => "")
        ).toLowerCase();
        if (!/speak (?:to|with) people directly/i.test(afterClose)) {
          console.log("✅ Popup CTA đã đóng bằng nút Close.");
          return;
        }
      } catch {
        // Continue to next close candidate.
      }
    }

    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(500);

    const finalText = (
      await page.locator("body").innerText().catch(() => "")
    ).toLowerCase();

    if (!/speak (?:to|with) people directly/i.test(finalText)) {
      console.log("✅ Popup CTA đã đóng.");
      return;
    }

    throw new Error(
      "Đã nhận diện popup CTA nhưng Facebook không đóng popup sau khi click Not now."
    );
  }
}

/* ============================================================
   PHOTO / VIDEO
============================================================ */

async function findPhotoVideoButton(
  page: Page
): Promise<Locator | null> {
  const dialog = await getComposerDialog(page);

  // Một số phiên bản Facebook render nút chọn ảnh bên ngoài
  // [role="dialog"], dù cửa sổ Create post vẫn đang mở.
  const scopes: Locator[] = dialog ? [dialog, page.locator("body")] : [page.locator("body")];

  const selectors = [
    '[aria-label*="Photo/video" i]',
    '[aria-label*="Photo / video" i]',
    '[aria-label*="Add photos/videos" i]',
    '[aria-label*="Add photo/video" i]',
    '[aria-label*="Ảnh/video" i]',
    '[aria-label*="Ảnh / video" i]',
    '[role="button"]:has-text("Photo/video")',
    '[role="button"]:has-text("Photo / video")',
    '[role="button"]:has-text("Add photos/videos")',
    '[role="button"]:has-text("Ảnh/video")',
    '[role="button"]:has-text("Ảnh / video")'
  ];

  for (const scope of scopes) {
    for (const selector of selectors) {
      const locators = scope.locator(selector);
      const count = await locators.count().catch(() => 0);

      for (let i = count - 1; i >= 0; i--) {
        const locator = locators.nth(i);
        if (
          await locator.isVisible().catch(() => false) &&
          await locator.isEnabled().catch(() => true)
        ) {
          return locator;
        }
      }
    }

    // Fallback theo nhãn hiển thị, bao gồm một số biến thể ngôn ngữ.
    const textLocators = [
      scope.getByText(/Photo\s*\/\s*video/i),
      scope.getByText(/Add photos?\s*\/\s*videos?/i),
      scope.getByText(/Ảnh\s*\/\s*video/i),
      scope.getByText(/Thêm ảnh/i)
    ];

    for (const matches of textLocators) {
      const count = await matches.count().catch(() => 0);
      for (let i = count - 1; i >= 0; i--) {
        const locator = matches.nth(i);
        if (await locator.isVisible().catch(() => false)) {
          return locator;
        }
      }
    }
  }

  return null;
}

async function uploadImages(
  page: Page,
  imagePaths: string[]
): Promise<void> {
  if (imagePaths.length === 0) {
    throw new Error("Bài này không có ảnh.");
  }

  for (const imagePath of imagePaths) {
    if (!fs.existsSync(imagePath)) {
      throw new Error(`Không tìm thấy ảnh:\n${imagePath}`);
    }
  }

  console.log(`🖼️ Upload ${imagePaths.length} ảnh...`);

  // Prefer Facebook's native file input. Clicking Photo/video is unreliable
  // in the current Page composer: the visible element may be inside a nested
  // scroll area and Playwright can time out while trying to scroll it.
  const allFileInputs = page.locator('input[type="file"]');
  const inputCount = await allFileInputs.count();
  console.log(`🔎 Số input[type=file] đang có: ${inputCount}`);

  if (inputCount > 0) {
    const imageInputs = page.locator(
      'input[type="file"][accept*="image"]'
    );
    const imageInputCount = await imageInputs.count();

    const targetInput = imageInputCount > 0
      ? imageInputs.last()
      : allFileInputs.last();

    const accept = await targetInput.getAttribute("accept").catch(() => null);
    console.log(
      `📎 Dùng file input trực tiếp (accept=${accept ?? "không khai báo"}).`
    );

    await targetInput.setInputFiles(imagePaths, {
      timeout: ACTION_TIMEOUT
    });

    console.log(
      `✅ Đã gán ${imagePaths.length} ảnh trực tiếp vào input[type=file].`
    );
    await page.waitForTimeout(6_000);
    return;
  }

  // Fallback only if Facebook has not created a file input yet.
  console.log(
    "⚠️ Chưa có input[type=file], thử kích hoạt nút Photo/video..."
  );
  await dismissComposerSuggestions(page);

  const button = await findPhotoVideoButton(page);
  if (!button) {
    throw new Error(
      "Không tìm thấy input[type=file] hoặc nút Photo/video trong composer."
    );
  }

  const chooserPromise = page.waitForEvent("filechooser", {
    timeout: ACTION_TIMEOUT
  }).catch(() => null);

  await button.click({ timeout: ACTION_TIMEOUT });
  const chooser = await chooserPromise;

  if (chooser) {
    await chooser.setFiles(imagePaths);
    console.log(
      `✅ Đã gửi ${imagePaths.length} ảnh vào file chooser.`
    );
    await page.waitForTimeout(6_000);
    return;
  }

  // Facebook may create the input only after the upload surface is activated.
  const inputsAfterClick = page.locator('input[type="file"]');
  const countAfterClick = await inputsAfterClick.count();

  if (countAfterClick > 0) {
    const imageInputsAfterClick = page.locator(
      'input[type="file"][accept*="image"]'
    );
    const imageCountAfterClick = await imageInputsAfterClick.count();
    const targetAfterClick = imageCountAfterClick > 0
      ? imageInputsAfterClick.last()
      : inputsAfterClick.last();

    await targetAfterClick.setInputFiles(imagePaths, {
      timeout: ACTION_TIMEOUT
    });
    console.log(
      `✅ Đã gửi ${imagePaths.length} ảnh qua input[type=file] sau khi mở vùng upload.`
    );
    await page.waitForTimeout(6_000);
    return;
  }

  throw new Error(
    "Facebook không tạo filechooser hoặc input[type=file] để upload ảnh."
  );
}

/* ============================================================
   POST
============================================================ */

async function findPostButton(
  page: Page
): Promise<Locator | null> {
  const dialog =
    await getComposerDialog(page);

  if (!dialog) {
    return null;
  }

  const selectors = [
    '[aria-label="Post"]',
    '[aria-label="Đăng"]',
    'div[role="button"]:has-text("Post")',
    'div[role="button"]:has-text("Đăng")',
    'button:has-text("Post")',
    'button:has-text("Đăng")'
  ];

  for (const selector of selectors) {
    const locator =
      dialog
        .locator(selector)
        .last();

    if (
      await locator
        .isVisible()
        .catch(() => false) &&
      await locator
        .isEnabled()
        .catch(() => false)
    ) {
      return locator;
    }
  }

  return null;
}

class PostClickUncertainError extends Error {
  constructor(message: string) {
    super(
      `POST_CLICK_UNCERTAIN: ${message}`
    );
    this.name =
      "PostClickUncertainError";
  }
}

async function findNextButton(
  page: Page
): Promise<Locator | null> {
  const dialog =
    await getComposerDialog(page);

  if (!dialog) {
    return null;
  }

  const selectors = [
    '[aria-label="Next"]',
    '[aria-label="Tiếp"]',
    '[aria-label="Tiếp theo"]',
    'div[role="button"]:has-text("Next")',
    'div[role="button"]:has-text("Tiếp")',
    'button:has-text("Next")',
    'button:has-text("Tiếp")'
  ];

  for (const selector of selectors) {
    const locator =
      dialog
        .locator(selector)
        .last();

    if (
      await locator
        .isVisible()
        .catch(() => false) &&
      await locator
        .isEnabled()
        .catch(() => false)
    ) {
      return locator;
    }
  }

  return null;
}

async function clickNextAfterUpload(
  page: Page
): Promise<void> {
  // Some Page accounts still use the multi-step photo flow with Next.
  // The current Page composer can instead preview the photos and expose Post
  // immediately, so do not wait forever for a Next button that does not exist.
  const deadline = Date.now() + 7_000;

  while (Date.now() < deadline) {
    const next = await findNextButton(page);
    if (next) {
      console.log("➡️ Facebook dùng luồng nhiều bước. Click Next...");
      await next.click({ timeout: ACTION_TIMEOUT });
      await page.waitForTimeout(2_000);
      console.log("✅ Đã click Next.");
      return;
    }

    const postButton = await findPostButton(page);
    if (postButton) {
      console.log(
        "ℹ️ Facebook Page dùng composer đăng trực tiếp: không có Next, giữ nguyên màn hình Post."
      );
      return;
    }

    await page.waitForTimeout(500);
  }

  throw new Error(
    "Sau khi upload ảnh không tìm thấy nút Next hoặc Post trong composer."
  );
}


/* ============================================================
   POST
   ============================================================ */

function normalizePostText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function getCaptionProbes(caption: string): string[] {
  const normalized = normalizePostText(caption);
  if (normalized.length < 20) {
    return normalized.length >= 12 ? [normalized] : [];
  }

  // Check two distinctive fragments instead of requiring the entire caption.
  const probes = [
    normalized.slice(0, 28),
    normalized.slice(34, 58)
  ].filter((probe) => probe.length >= 18);

  return [...new Set(probes)];
}

async function isPagePostComposerOpen(
  page: Page
): Promise<boolean> {
  const pathname = new URL(page.url()).pathname.toLowerCase();
  if (pathname.includes("/post/create")) return true;

  // Do not use findComposer(): the Page's persistent post launcher remains
  // visible after publishing and must not be mistaken for the modal composer.
  return Boolean(await getComposerDialog(page));
}

async function pageShowsCaption(
  page: Page,
  caption: string
): Promise<boolean> {
  const probes = getCaptionProbes(caption);
  if (probes.length === 0) return false;

  const pathname = new URL(page.url()).pathname.toLowerCase();
  if (pathname.includes("/post/create")) return false;

  // Check rendered text and DOM text because Facebook may expose them
  // differently while the feed is updating.
  const body = page.locator("body");
  const [innerText, textContent] = await Promise.all([
    body.innerText().catch(() => ""),
    body.textContent().catch(() => "")
  ]);

  const normalizedBody = normalizePostText(
    `${innerText}\n${textContent}`
  );

  const firstProbeFound =
    normalizedBody.includes(probes[0]);

  const secondProbeFound =
    probes.length < 2 ||
    normalizedBody.includes(probes[1]);

  if (firstProbeFound && secondProbeFound) {
    console.log(
      `✅ Đã tìm thấy ${probes.length} đoạn caption đặc trưng trên trang Facebook Page.`
    );
    return true;
  }

  // Fallback to Playwright's text engine for Facebook's accessible text.
  const rawFragment = caption
    .replace(/^\s+/, "")
    .slice(0, 36)
    .trim();

  if (rawFragment.length >= 18) {
    const textLocator = page.getByText(
      rawFragment,
      { exact: false }
    ).last();

    if (await textLocator.isVisible().catch(() => false)) {
      console.log(
        "✅ Đã tìm thấy đoạn đầu caption bằng bộ tìm kiếm text của Playwright."
      );
      return true;
    }
  }

  return false;
}

async function publishPost(
  page: Page,
  caption: string
): Promise<void> {
  let button: Locator | null = null;
  const deadline = Date.now() + 20_000;

  while (Date.now() < deadline) {
    button = await findPostButton(page);
    if (button) break;
    await page.waitForTimeout(500);
  }

  if (!button) {
    throw new Error(
      "Không tìm thấy nút Post/Đăng trong composer sau khi upload ảnh."
    );
  }

  // Click once only. Never retry automatically after an uncertain result.
  try {
    console.log("🖱️ Đang click Post đúng một lần...");
    await button.click({ timeout: ACTION_TIMEOUT });
    console.log("✅ Playwright đã thực hiện click Post; đang xác minh kết quả...");
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : String(error);
    throw new PostClickUncertainError(reason);
  }

  const confirmDeadline = Date.now() + 45_000;
  let composerClosed = false;
  let postVisible = false;
  let returnedToPage = false;

  while (Date.now() < confirmDeadline) {
    composerClosed = !(await isPagePostComposerOpen(page));

    const currentUrl = page.url();
    const currentPath = new URL(currentUrl).pathname.toLowerCase();
    returnedToPage = !currentPath.includes("/post/create");

    // Only inspect the feed after the actual modal composer has disappeared.
    if (composerClosed && returnedToPage) {
      postVisible = await pageShowsCaption(page, caption);

      if (postVisible) {
        console.log("✅ Đã tìm thấy caption trong nội dung Facebook Page.");
        console.log("✅ Composer đã đóng và đã rời giao diện tạo bài.");
        console.log("🎉 Xác nhận đăng bài Facebook Page thành công.");
        return;
      }
    }

    if (composerClosed) {
      console.log(
        "ℹ️ Composer đã đóng; đang kiểm tra caption trong trang Facebook Page..."
      );
    }

    await page.waitForTimeout(1_000);
  }

  const currentUrl = page.url();
  throw new PostClickUncertainError(
    `Đã click Post một lần nhưng chưa xác minh được caption mới sau 45 giây. ` +
    `Composer ${composerClosed ? "đã đóng" : "vẫn đang mở"}; ` +
    `đã rời composer ${returnedToPage ? "có" : "chưa"}; ` +
    `caption ${postVisible ? "đã tìm thấy" : "chưa tìm thấy"}; URL: ${currentUrl}. ` +
    "Không tự động click lại để tránh đăng trùng."
  );
}


/* ============================================================
   ONE PERSONAL POST
============================================================ */

async function postOne(
  page: Page,
  caption: Caption,
  images: string[],
  postNumber: number
): Promise<void> {
  console.log(
    "\n------------------------------------------"
  );

  console.log(
    `📝 Facebook Page — 1 bài trong lần chạy này`
  );

  console.log(
    `🖼️ ${images.length} ảnh`
  );

  images.forEach(
    (image, index) => {
      console.log(
        `   ${index + 1}. ${path.basename(image)}`
      );
    }
  );

  /*
   * Luôn mở Facebook Page thật.
   */
  await page.goto(
    "https://www.facebook.com/profile.php?id=61565902337879",
    {
      waitUntil:
        "domcontentloaded",
      timeout: 45_000
    }
  );

  await waitForFacebook(
    page
  );

  await page.waitForTimeout(
    2_500
  );

  /*
   * Xác nhận đang đứng đúng Facebook Page trước khi mở composer.
   * Nếu Facebook vẫn đang chuyển trang/re-render thì chờ thêm.
   */
  const targetPageId =
    "61565902337879";

  const pageDeadline =
    Date.now() + 15_000;

  while (Date.now() < pageDeadline) {
    if (
      page.url().includes(
        `id=${targetPageId}`
      )
    ) {
      break;
    }

    await page.waitForTimeout(500);
  }

  if (
    !page.url().includes(
      `id=${targetPageId}`
    )
  ) {
    throw new Error(
      "Facebook chưa ổn định ở đúng Page Đảo Bánh Quy."
    );
  }

  /*
   * Mở composer.
   */
  await openComposer(
    page
  );

  /*
   * Caption.
   */
  await fillCaption(
    page,
    caption.fullCaption
  );

  /*
   * Đóng popup gợi ý trước khi click Photo/video.
   */
  await dismissComposerSuggestions(
    page
  );

  /*
   * Upload đủ 4 ảnh trong một lần.
   */
  await uploadImages(
    page,
    images
  );

  /*
   * Facebook đôi khi tự bật popup "Speak with people directly"
   * sau khi upload media. Chọn Not now để tiếp tục đăng bài.
   */
  await dismissComposerSuggestions(
    page,
    12_000
  );

  await clickNextAfterUpload(page);

  // Một số tài khoản hiển thị popup CTA sau khi chuyển bước.
  await dismissComposerSuggestions(
    page,
    2_500
  );

  /*
   * TEST_MODE chỉ dùng khi cần kiểm tra UI.
   */
  if (TEST_MODE) {
    console.log(
      "\n🧪 TEST_MODE = true"
    );

    console.log(
      "⏸️ Đã chuẩn bị bài nhưng KHÔNG click Post."
    );

    await page.pause();

    return;
  }

  /*
   * Chỉ tới đây mới click Post.
   */
  await publishPost(
    page,
    caption.fullCaption
  );

  console.log(
    "✅ Đã click Post."
  );
}

/* ============================================================
   MAIN
============================================================ */

async function main(): Promise<void> {
  console.log(
    "\n=========================================="
  );

  console.log(`🔧 Version: ${FILE_VERSION}`);

  console.log(
    "       FACEBOOK FACEBOOK PAGE POSTER"
  );

  console.log(
    "==========================================\n"
  );

  const campaignName =
    getCurrentCampaignName();

  const campaign =
    loadCampaign(
      campaignName
    );

  console.log(
    `🎯 Campaign: ${campaign.name}`
  );

  console.log(`[CAPTIONS SOURCE] ${CAPTIONS_FILE}`);
  const savedCaptions =
    readJson<SavedCaptions>(
      CAPTIONS_FILE
    );

  if (
    savedCaptions.campaign !==
    campaignName
  ) {
    throw new Error(
      `Campaign hiện tại là "${campaignName}" nhưng captions.json đang thuộc campaign "${savedCaptions.campaign}". ` +
      "Hãy chạy BAT campaign-aware để generate caption mới trước."
    );
  }

  if (
    !Array.isArray(
      savedCaptions.captions
    ) ||
    savedCaptions.captions.length === 0
  ) {
    throw new Error(
      "captions.json không có caption."
    );
  }

  const captions =
    savedCaptions.captions;

  const imagesPerPost = campaign.imageCount ?? 8;

  const randomImages =
    campaign.randomImages ??
    true;

  const allImages =
    getImages(
      campaign.imageFolder
    );

  if (
    allImages.length <
    imagesPerPost
  ) {
    throw new Error(
      `Không đủ ảnh: cần ${imagesPerPost}, có ${allImages.length}.`
    );
  }

  console.log(
    `🖼️ Tổng ảnh: ${allImages.length}`
  );

  console.log(
    `🖼️ Ảnh / bài: ${imagesPerPost}`
  );

  console.log(
    `🔀 Random ảnh: ${randomImages}`
  );

  const state =
    loadState(
      campaignName
    );

  /*
   * Chỉ mở browser một lần.
   * Mỗi lần chạy chỉ đăng một bài.
   */
  const context:
    BrowserContext =
    await chromium.launchPersistentContext(
      PROFILE_DIR,
      {
        headless: false,
        viewport: null,
        args: [
          "--start-maximized"
        ]
      }
    );

  try {
    const pages =
      context.pages();

    const page =
      pages.length > 0
        ? pages[0]
        : await context.newPage();

    /*
     * Check session.
     */
    await page.goto(
      "https://www.facebook.com/profile.php?id=61565902337879",
      {
        waitUntil:
          "domcontentloaded",
        timeout: 45_000
      }
    );

    await waitForFacebook(
      page
    );

    /*
     * Chờ Facebook ổn định đúng Page trước khi bắt đầu thao tác.
     */
    const targetPageId =
      "61565902337879";

    const pageDeadline =
      Date.now() + 15_000;

    while (Date.now() < pageDeadline) {
      if (
        page.url().includes(
          `id=${targetPageId}`
        )
      ) {
        break;
      }

      await page.waitForTimeout(500);
    }

    if (
      !page.url().includes(
        `id=${targetPageId}`
      )
    ) {
      throw new Error(
        "Facebook chưa ổn định ở đúng Page Đảo Bánh Quy."
      );
    }

    const loginDetected =
      await page
        .locator(
          'input[name="email"], input[name="pass"]'
        )
        .first()
        .isVisible()
        .catch(
          () => false
        );

    if (loginDetected) {
      console.log(
        "\n⚠️ Facebook chưa đăng nhập."
      );

      console.log(
        "👉 Đăng nhập bằng tay rồi chạy lại."
      );

      return;
    }

    console.log(
      "✅ Facebook session OK."
    );

    console.log(
      `📅 Hôm nay: ${new Date().toISOString().slice(0, 10)}`
    );
const captionIndex =
      state.nextCaptionIndex % captions.length;

    const caption = captions[captionIndex];

    const selectedImages = randomImages
      ? shuffle(allImages).slice(0, imagesPerPost)
      : allImages.slice(0, imagesPerPost);

    console.log(
      `\n✍️ Caption ${captionIndex + 1}/${captions.length}`
    );
    console.log(
      `🖼️ Facebook Page: chuẩn bị ${imagesPerPost} ảnh cho bài này.`
    );

    await postOne(
      page,
      caption,
      selectedImages,
      1
    );

    // Hand off the exact successful Facebook Page post to Instagram + Threads.
    // This is a separate file so the existing Facebook batch/group workflow is untouched.
    const socialBatchFile = path.join(DATA_DIR, "social-current-post.json");
    const socialBatch = {
      createdAt: new Date().toISOString(),
      campaign: campaignName,
      campaignName: campaign.name,
      posts: [{
        index: captionIndex + 1,
        caption: {
          content: caption.content,
          fullCaption: caption.fullCaption,
          hashtags: caption.hashtags
        },
        images: selectedImages.map(image => path.resolve(image))
      }]
    };
    const socialTempFile = `${socialBatchFile}.tmp`;
    fs.writeFileSync(socialTempFile, JSON.stringify(socialBatch, null, 2), "utf8");
    fs.renameSync(socialTempFile, socialBatchFile);
    console.log(`\n📦 Đã lưu bài Facebook thành công để chuyển sang Instagram + Threads: ${socialBatchFile}`);

    state.nextCaptionIndex =
      (captionIndex + 1) % captions.length;
writeJson(
      STATE_FILE,
      state
    );

    console.log(
      "🎉 Đăng bài Facebook Page thành công."
    );

    console.log(
      "\n=========================================="
    );

    console.log(
      "              HOÀN TẤT"
    );

    console.log(
      "=========================================="
    );

    console.log(
      `🎯 Campaign: ${campaign.name}`
    );
console.log(
      "==========================================\n"
    );
  } finally {
    await context.close();
  }
}

main().catch(
  (error) => {
    console.error(
      "\n❌ FATAL ERROR:\n"
    );

    console.error(
      error
    );

    process.exit(1);
  }
);