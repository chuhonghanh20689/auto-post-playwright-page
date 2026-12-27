import Groq from "groq-sdk";
import * as fs from "fs";
import * as path from "path";
import { SHARED_CAPTIONS_DIR } from "./shared-caption-paths";

// Environment and shared caption path are initialized by shared-caption-paths.ts.

/* =========================================================
   CONFIG
========================================================= */

const API_KEY = process.env.GROQ_API_KEY;

if (!API_KEY) {
  console.error("❌ Không tìm thấy GROQ_API_KEY trong .env");
  process.exit(1);
}

const ai = new Groq({
  apiKey: API_KEY,
});

const TOTAL_CAPTIONS = 25;
const BATCH_SIZE = 2; // Giữ batch nhỏ; prompt đã được rút gọn để tránh vượt TPM.
const MODEL = "openai/gpt-oss-120b";
const MAX_RATE_LIMIT_RETRIES = 5;

/* =========================================================
   PATHS
========================================================= */

const CONFIG_DIR = path.join(
  __dirname,
  "config"
);

const CAMPAIGN_CONFIG_FILE = path.join(
  CONFIG_DIR,
  "campaign-config.json"
);

const CAMPAIGNS_DIR = process.env.SHARED_CAMPAIGNS_DIR?.trim() || path.resolve(__dirname, "..", "..", "campaigns");

const OUTPUT_DIR = SHARED_CAPTIONS_DIR;
const OUTPUT_FILE = path.join(OUTPUT_DIR, "current.json");
const HISTORY_FILE = path.join(OUTPUT_DIR, "history.json");
const CYCLE_STATE_FILE = path.resolve(__dirname, "..", "..", "campaign-state.json");

/* =========================================================
   FOOTER
   Gemini KHÔNG được viết phần này.
========================================================= */

const FOOTER = `--------------------------------------------
Đảo bánh quy
📞 0859796267
Zalo: 0859796267
ADD2: 28 Xuân La, Tây Hồ, Hà Nội
ADD3: 24 Quan Nhân, Thanh Xuân, Hà Nội`;

/* =========================================================
   TYPES
========================================================= */

interface CampaignConfig {
  currentCampaign: string;
}

interface CampaignData {
  name: string;
  mainKeyword: string;

  primaryKeywords: string[];

  productKeywords: string[];

  audienceKeywords: string[];

  angles: string[];

  hashtags: string[];

  secondaryOccasions: string[];

  instruction: string;
}

interface GeneratedCaption {
  keyword: string;
  content: string;
  hashtags: string[];
  fullCaption: string;
}

interface SavedCaptions {
  campaign: string;
  cycleStartedOn?: string;
  generatedAt: string;
  captions: GeneratedCaption[];
}

/* =========================================================
   LOAD CAMPAIGN CONFIG
========================================================= */

function loadCampaignConfig(): CampaignConfig {

  if (
    !fs.existsSync(
      CAMPAIGN_CONFIG_FILE
    )
  ) {
    throw new Error(
      `❌ Không tìm thấy file:

${CAMPAIGN_CONFIG_FILE}`
    );
  }

  try {

    const raw =
      fs.readFileSync(
        CAMPAIGN_CONFIG_FILE,
        "utf-8"
      );

    const config =
      JSON.parse(
        raw
      ) as CampaignConfig;

    if (
      !config.currentCampaign ||
      typeof config.currentCampaign !== "string"
    ) {
      throw new Error(
        'campaign-config.json phải có dạng: {"currentCampaign":"20-10"}'
      );
    }

    return config;

  } catch (error) {

    throw new Error(
      `❌ Không đọc được campaign-config.json.\n${error}`
    );
  }
}

/* =========================================================
   LOAD CAMPAIGN DATA
========================================================= */

function loadCampaignData(
  campaignId: string
): CampaignData {

  const campaignFile =
    path.join(
      CAMPAIGNS_DIR,
      `${campaignId}.json`
    );

  if (
    !fs.existsSync(
      campaignFile
    )
  ) {
    throw new Error(
      `❌ Không tìm thấy campaign:

${campaignFile}

Hãy kiểm tra currentCampaign trong:

${CAMPAIGN_CONFIG_FILE}`
    );
  }

  try {

    const raw =
      fs.readFileSync(
        campaignFile,
        "utf-8"
      );

    const campaign =
      JSON.parse(
        raw
      ) as CampaignData;

    if (
      !campaign.name
    ) {
      throw new Error(
        "Campaign thiếu field: name"
      );
    }

    if (
      !campaign.mainKeyword
    ) {
      throw new Error(
        "Campaign thiếu field: mainKeyword"
      );
    }

    if (
      !Array.isArray(
        campaign.primaryKeywords
      ) ||
      campaign.primaryKeywords.length === 0
    ) {
      throw new Error(
        "Campaign thiếu primaryKeywords."
      );
    }

    if (
      !Array.isArray(
        campaign.productKeywords
      ) ||
      campaign.productKeywords.length === 0
    ) {
      throw new Error(
        "Campaign thiếu productKeywords."
      );
    }

    if (
      !Array.isArray(
        campaign.audienceKeywords
      ) ||
      campaign.audienceKeywords.length === 0
    ) {
      throw new Error(
        "Campaign thiếu audienceKeywords."
      );
    }

    if (
      !Array.isArray(
        campaign.angles
      ) ||
      campaign.angles.length === 0
    ) {
      throw new Error(
        "Campaign thiếu angles."
      );
    }

    if (
      !Array.isArray(
        campaign.hashtags
      ) ||
      campaign.hashtags.length === 0
    ) {
      throw new Error(
        "Campaign thiếu hashtags."
      );
    }

    if (
      !Array.isArray(
        campaign.secondaryOccasions
      )
    ) {
      campaign.secondaryOccasions = [];
    }

    if (
      !campaign.instruction
    ) {
      campaign.instruction = "";
    }

    return campaign;

  } catch (error) {

    throw new Error(
      `❌ Không đọc được campaign ${campaignId}.json.\n${error}`
    );
  }
}

/* =========================================================
   LOAD HISTORY
========================================================= */

function loadHistory(): GeneratedCaption[] {

  if (
    !fs.existsSync(
      HISTORY_FILE
    )
  ) {
    return [];
  }

  try {

    const raw =
      fs.readFileSync(
        HISTORY_FILE,
        "utf-8"
      );

    const parsed =
      JSON.parse(
        raw
      );

    if (
      !Array.isArray(
        parsed
      )
    ) {
      return [];
    }

    return parsed;

  } catch {

    console.log(
      "⚠️ Không đọc được captions-history.json."
    );

    console.log(
      "⚠️ Sẽ bắt đầu history mới."
    );

    return [];
  }
}

/* =========================================================
   SAVE HISTORY
========================================================= */

function saveHistory(
  captions: GeneratedCaption[]
) {

  if (
    !fs.existsSync(
      OUTPUT_DIR
    )
  ) {
    fs.mkdirSync(
      OUTPUT_DIR,
      {
        recursive: true
      }
    );
  }

  /*
   * Giữ tối đa 100 caption gần nhất.
   */
  const limitedHistory =
    captions.slice(
      -100
    );

  fs.writeFileSync(
    HISTORY_FILE,
    JSON.stringify(
      limitedHistory,
      null,
      2
    ),
    "utf-8"
  );

  console.log(
    `💾 Đã lưu history: ${limitedHistory.length} caption`
  );
}

/* =========================================================
   JSON SCHEMA
========================================================= */

const responseSchema = {

  type: "object",

  properties: {

    captions: {

      type: "array",

      items: {

        type: "object",

        properties: {

          keyword: {
            type: "string",

            description:
              "Primary keyword hoặc keyword SEO chính được sử dụng trong caption."
          },

          content: {
            type: "string",

            description:
              "Toàn bộ caption theo campaign; nếu campaign yêu cầu song ngữ thì tiếng Việt trước, tiếng Anh sau. Tự nhiên, đúng giọng và không nhồi keyword."
          },

          hashtags: {

            type: "array",

            items: {
              type: "string"
            },

            description:
              "3 đến 5 hashtag liên quan."
          }
        },

        required: [
          "keyword",
          "content",
          "hashtags"
        ]
      }
    }
  },

  required: [
    "captions"
  ]
};

/* =========================================================
   GENERATE BATCH
========================================================= */

async function generateBatch(
  batchNumber: number,
  count: number,
  campaign: CampaignData,
  existingCaptions: GeneratedCaption[]
): Promise<GeneratedCaption[]> {

  console.log(
    `\n🤖 Đang tạo batch ${batchNumber} — ${count} caption...`
  );

  // Chỉ gửi một phần danh sách từ khóa/angles trong mỗi batch để giữ prompt gọn.
  // Các mục được xoay vòng theo batch, nên toàn bộ campaign vẫn được khai thác qua nhiều lần chạy.
  const rotateList = (items: string[], limit: number): string[] => {
    if (!items.length) return [];
    if (items.length <= limit) return items;
    const offset = ((batchNumber - 1) * limit) % items.length;
    return Array.from({ length: limit }, (_, i) => items[(offset + i) % items.length]);
  };

  const previousExamples = existingCaptions
    .slice(-3)
    .map((item) => {
      const shortContent = item.content.length > 260
        ? `${item.content.slice(0, 260)}…`
        : item.content;
      return `- ${item.keyword}: ${shortContent}`;
    })
    .join("\n");

  const campaignInstruction = campaign.instruction?.trim() || "";
  const prompt = `
Bạn viết caption Facebook cho Đảo Bánh Quy.

Hãy tạo đúng ${count} caption khác nhau cho campaign "${campaign.name}".
Từ khóa chính của campaign: ${campaign.mainKeyword}.

HƯỚNG DẪN CAMPAIGN (ưu tiên cao nhất, làm theo nội dung này):
${campaignInstruction}

TỪ KHÓA THAM KHẢO (chỉ chọn từ phù hợp, không nhồi nhét):
Primary: ${rotateList(campaign.primaryKeywords, 10).join(" | ")}
Product: ${rotateList(campaign.productKeywords, 8).join(" | ")}
Audience: ${rotateList(campaign.audienceKeywords, 6).join(" | ")}
Angles: ${rotateList(campaign.angles, 8).join(" | ")}
Hashtags: ${rotateList(campaign.hashtags, 12).join(" ")}

QUY TẮC CHUNG:
- Nội dung phải đúng chủ đề campaign và bám sát các chỉ dẫn ở trên.
- Ưu tiên tự nhiên, có góc nhìn riêng; không viết như quảng cáo nếu campaign yêu cầu chia sẻ/giải trí.
- Chỉ dùng thông tin sản phẩm có trong dữ liệu; không tự bịa giá, ưu đãi, nguyên liệu, tồn kho hay cam kết.
- Keyword phải nằm trong câu tự nhiên. Không liệt kê từ khóa.
- Hashtag chọn lọc, liên quan trực tiếp; không bắt buộc dùng hết danh sách.
- Không sao chép hoặc viết lại quá gần các caption đã có:
${previousExamples || "(Chưa có caption cũ.)"}

ĐỘ DÀI:
Linh hoạt theo nội dung. Không kéo dài cho đủ câu hoặc ký tự; viết vừa đủ để truyền tải ý.

FOOTER:
Không thêm số điện thoại, Zalo, địa chỉ hoặc footer. Code sẽ tự động thêm footer.

OUTPUT:
Chỉ trả về JSON đúng schema. Trường "content" chứa toàn bộ caption; nếu hướng dẫn campaign yêu cầu song ngữ thì đặt tiếng Việt trước, tiếng Anh sau trong cùng trường.
Phải tạo đủ ${count} caption.
`;

  console.log(`🧾 Độ dài prompt: ${prompt.length.toLocaleString()} ký tự`);

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const getRateLimitWaitMs = (error: any, retryNumber: number): number => {
    const headers = error?.headers;
    const retryAfter = Number(headers?.get?.("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      return retryAfter * 1000;
    }

    // Groq reports reset values like "25.957s" for token limits.
    const resetTokens = headers?.get?.("x-ratelimit-reset-tokens");
    const resetMatch = typeof resetTokens === "string"
      ? resetTokens.match(/([\d.]+)s/i)
      : null;
    if (resetMatch) {
      return Math.ceil(Number(resetMatch[1]) * 1000) + 500;
    }

    // The error body can report a precise wait (for example "try again in 142.5ms").
    const message = String(error?.message || "");
    const waitMatch = message.match(/try again in\s*([\d.]+)\s*(ms|s)/i);
    if (waitMatch) {
      return Math.ceil(Number(waitMatch[1]) * (waitMatch[2].toLowerCase() === "s" ? 1000 : 1)) + 500;
    }

    // Nếu Groq không gửi header reset, chờ đủ lâu để cửa sổ TPM được làm mới.
    return Math.max(60_000, Math.min(1000 * 2 ** retryNumber, 60_000));
  };

  try {

    let response;
    for (let attempt = 0; ; attempt++) {
      try {
        response = await ai.chat.completions.create({

        model: MODEL,

        messages: [
          {
            role: "system",
            content: "Bạn là trợ lý viết caption Facebook. Chỉ trả về JSON hợp lệ theo yêu cầu của người dùng."
          },
          {
            role: "user",
            content: `${prompt}\n\nJSON schema mong muốn:\n${JSON.stringify(responseSchema)}`
          }
        ],

        response_format: {
          type: "json_object"
        },

        temperature: 0.8
      });
        break;
      } catch (error: any) {
        const isRateLimit = error?.status === 429 || error?.code === "rate_limit_exceeded";
        if (!isRateLimit || attempt >= MAX_RATE_LIMIT_RETRIES) {
          throw error;
        }

        const waitMs = getRateLimitWaitMs(error, attempt);
        console.log(`⏳ Groq đang giới hạn tốc độ. Chờ ${Math.ceil(waitMs / 1000)} giây rồi thử lại (${attempt + 1}/${MAX_RATE_LIMIT_RETRIES})...`);
        await sleep(waitMs);
      }
    }

    const outputText =
      response.choices[0]?.message?.content;

    if (
      !outputText
    ) {
      throw new Error(
        "Groq không trả về nội dung caption."
      );
    }

    const parsed =
      JSON.parse(
        outputText
      );

    if (
      !parsed.captions ||
      !Array.isArray(
        parsed.captions
      )
    ) {
      throw new Error(
        "JSON trả về không có mảng captions."
      );
    }

    /*
     * Keyword hợp lệ bao gồm cả 3 nhóm.
     */
    const allowedKeywords =
      new Set([
        ...campaign.primaryKeywords,
        ...campaign.productKeywords,
        ...campaign.audienceKeywords
      ]);

    const result:
      GeneratedCaption[] =
      parsed.captions

        .map(
          (item: any) => {

            const rawKeyword =
              String(
                item.keyword || ""
              ).trim();

            // Groq đôi khi diễn đạt keyword khác chính xác chuỗi trong campaign.
            // Chuẩn hóa về keyword hợp lệ thay vì loại bỏ cả caption.
            const keyword =
              allowedKeywords.has(rawKeyword)
                ? rawKeyword
                : campaign.primaryKeywords.find((k) =>
                    rawKeyword.toLowerCase().includes(k.toLowerCase()) ||
                    k.toLowerCase().includes(rawKeyword.toLowerCase())
                  ) || campaign.primaryKeywords[0];

            const content =
              String(
                item.content || ""
              ).trim();

            const hashtags =
              Array.isArray(
                item.hashtags
              )
                ? item.hashtags
                    .map(
                      (h: any) =>
                        String(h).trim()
                    )
                    .filter(
                      Boolean
                    )
                : [];

            return {
              keyword,
              content,
              hashtags,
              fullCaption: ""
            };
          }
        )

        .filter(
          (
            item: GeneratedCaption
          ) =>
            item.keyword &&
            item.content
        );

    if (result.length === 0) {
      console.error(
        `⚠️ Groq có trả JSON nhưng không có caption hợp lệ. Raw output:`,
        outputText
      );
    }

    return result;

  } catch (error) {

    console.error(
      `❌ Lỗi khi tạo batch ${batchNumber}:`
    );

    const apiError = error as any;
    console.error(apiError?.message || error);

    return [];
  }
}

/* =========================================================
   REMOVE DUPLICATES
========================================================= */

function removeDuplicates(
  captions: GeneratedCaption[]
): GeneratedCaption[] {

  const seen =
    new Set<string>();

  const result:
    GeneratedCaption[] = [];

  for (
    const caption of captions
  ) {

    const normalized =
      caption.content
        .toLowerCase()
        .replace(
          /\s+/g,
          " "
        )
        .trim();

    if (
      seen.has(
        normalized
      )
    ) {
      continue;
    }

    seen.add(
      normalized
    );

    result.push(
      caption
    );
  }

  return result;
}

/* =========================================================
   REMOVE HISTORY DUPLICATES
========================================================= */

function removeHistoryDuplicates(
  captions: GeneratedCaption[],
  history: GeneratedCaption[]
): GeneratedCaption[] {

  const historySet =
    new Set(
      history.map(
        (item) =>
          item.content
            .toLowerCase()
            .replace(
              /\s+/g,
              " "
            )
            .trim()
      )
    );

  return captions.filter(
    (caption) => {

      const normalized =
        caption.content
          .toLowerCase()
          .replace(
            /\s+/g,
            " "
          )
          .trim();

      return !historySet.has(
        normalized
      );
    }
  );
}

/* =========================================================
   BUILD FULL CAPTION
========================================================= */

function buildFullCaption(
  caption: GeneratedCaption
): GeneratedCaption {

  const hashtagText =
    caption.hashtags.join(
      " "
    );

  const fullCaption =
`${caption.content}

${hashtagText}

${FOOTER}`;

  return {
    ...caption,
    fullCaption
  };
}

/* =========================================================
   SAVE CAPTIONS
========================================================= */

function saveCaptions(
  campaignId: string,
  captions: GeneratedCaption[]
) {
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(
      OUTPUT_DIR,
      {
        recursive: true
      }
    );
  }

  let cycleStartedOn: string | undefined;
  try { cycleStartedOn = (JSON.parse(fs.readFileSync(CYCLE_STATE_FILE, "utf8")) as { startedOn?: string }).startedOn; } catch {}
  const output: SavedCaptions = {
    campaign: campaignId,
    cycleStartedOn,
    generatedAt: new Date().toISOString(),
    captions
  };

  fs.writeFileSync(
    OUTPUT_FILE,
    JSON.stringify(
      output,
      null,
      2
    ),
    "utf-8"
  );

  console.log(
    `\n💾 Đã lưu captions cho campaign "${campaignId}":`
  );

  console.log(
    OUTPUT_FILE
  );
}

/* =========================================================
   MAIN
========================================================= */

async function main() {

  console.log(
    "\n============================================"
  );

  console.log(
    "       GROQ CAPTION GENERATOR"
  );

  console.log(
    "============================================"
  );

  /*
   * 1. Đọc current campaign
   */

  const config =
    loadCampaignConfig();

  console.log(
    `🎯 Current campaign: ${config.currentCampaign}`
  );

  /*
   * 2. Đọc campaign JSON
   */

  const campaign =
    loadCampaignData(
      config.currentCampaign
    );

  console.log(
    `📢 Campaign: ${campaign.name}`
  );

  console.log(
    `⭐ Main keyword: ${campaign.mainKeyword}`
  );

  console.log(
    `🎯 Primary keywords: ${campaign.primaryKeywords.length}`
  );

  console.log(
    `📦 Product keywords: ${campaign.productKeywords.length}`
  );

  console.log(
    `👥 Audience keywords: ${campaign.audienceKeywords.length}`
  );

  console.log(
    `💡 Angles: ${campaign.angles.length}`
  );

  console.log(
    `#️⃣ Hashtags: ${campaign.hashtags.length}`
  );

  console.log(
    `\n📌 Caption mỗi lần chạy: ${TOTAL_CAPTIONS}`
  );

  /*
   * 3. Load history
   */

  const history =
    loadHistory();

  console.log(
    `📚 Caption trong history: ${history.length}`
  );

  /*
   * 4. Generate 25 captions
   */

  let captions:
    GeneratedCaption[] = [];

  let batchNumber = 1;

  while (
    captions.length <
    TOTAL_CAPTIONS
  ) {

    const remaining =
      TOTAL_CAPTIONS -
      captions.length;

    const count =
      Math.min(
        BATCH_SIZE,
        remaining
      );

    const previous = [
      ...history,
      ...captions
    ];

    const batch =
      await generateBatch(
        batchNumber,
        count,
        campaign,
        previous
      );

    if (
      batch.length === 0
    ) {

      console.log(
        `⚠️ Batch ${batchNumber} không tạo được caption.`
      );

      console.log(
        "🔄 Thử lại..."
      );

      batchNumber++;

      if (
        batchNumber > 20
      ) {

        console.log(
          "❌ Đã thử quá nhiều lần."
        );

        break;
      }

      continue;
    }

    /*
     * Loại caption trùng trong batch.
     */

    let cleanBatch =
      removeDuplicates(
        batch
      );

    /*
     * Loại caption đã có trong history.
     */

    cleanBatch =
      removeHistoryDuplicates(
        cleanBatch,
        [
          ...history,
          ...captions
        ]
      );

    captions.push(
      ...cleanBatch
    );

    console.log(
      `✅ Đã có ${captions.length}/${TOTAL_CAPTIONS} caption.`
    );

    batchNumber++;

    /*
     * Nghỉ giữa request.
     */

    if (
      captions.length <
      TOTAL_CAPTIONS
    ) {

      // Groq giới hạn theo token/phút. Giãn cách batch để tránh gửi dồn request.
      await new Promise((resolve) => setTimeout(resolve, 30_000));
    }
  }

  /*
   * Chỉ lấy đúng 25.
   */

  captions =
    captions
      .slice(
        0,
        TOTAL_CAPTIONS
      )
      .map(
        buildFullCaption
      );

  /*
   * Không đủ 25 => không coi là thành công.
   */

  if (
    captions.length <
    TOTAL_CAPTIONS
  ) {

    console.log(
      `\n❌ Chỉ tạo được ${captions.length}/${TOTAL_CAPTIONS} caption.`
    );

    console.log(
      "❌ Không nên dùng batch này để đăng."
    );

    return;
  }

  /*
   * Save current batch.
   */

  saveCaptions(
    config.currentCampaign,
    captions
  );

  /*
   * Save history.
   */

  const updatedHistory = [
    ...history,
    ...captions
  ];

  saveHistory(
    updatedHistory
  );

  /*
   * Keyword statistics.
   */

  console.log(
    "\n📊 Phân bổ keyword:"
  );

  const keywordStats:
    Record<string, number> =
    {};

  for (
    const caption of captions
  ) {

    keywordStats[
      caption.keyword
    ] =
      (
        keywordStats[
          caption.keyword
        ] || 0
      ) + 1;
  }

  console.log(
    "\n--- PRIMARY ---"
  );

  for (
    const keyword of
    campaign.primaryKeywords
  ) {

    console.log(
      `- ${keyword}: ${
        keywordStats[
          keyword
        ] || 0
      }`
    );
  }

  console.log(
    "\n--- PRODUCT ---"
  );

  for (
    const keyword of
    campaign.productKeywords
  ) {

    console.log(
      `- ${keyword}: ${
        keywordStats[
          keyword
        ] || 0
      }`
    );
  }

  console.log(
    "\n--- AUDIENCE ---"
  );

  for (
    const keyword of
    campaign.audienceKeywords
  ) {

    console.log(
      `- ${keyword}: ${
        keywordStats[
          keyword
        ] || 0
      }`
    );
  }

  /*
   * Done.
   */

  console.log(
    "\n============================================"
  );

  console.log(
    "                 HOÀN TẤT"
  );

  console.log(
    "============================================"
  );

  console.log(
    `🎯 Campaign: ${campaign.name}`
  );

  console.log(
    `⭐ Main keyword: ${campaign.mainKeyword}`
  );

  console.log(
    `✅ Caption: ${captions.length}`
  );

  console.log(
    `💾 Output: ${OUTPUT_FILE}`
  );

  console.log(
    `📚 History: ${HISTORY_FILE}`
  );

  console.log(
    `\n👉 captions.json đã được gắn campaign: ${config.currentCampaign}`
  );

  console.log(
    "👉 Chưa đăng Facebook — chỉ mới tạo content."
  );
}

/* =========================================================
   RUN
========================================================= */

main().catch(
  (error) => {

    console.error(
      "\n❌ Lỗi không xử lý được:"
    );

    console.error(
      error
    );

    process.exit(1);
  }
);
