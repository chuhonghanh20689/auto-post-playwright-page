import { env, threadsApiBase } from "./config";
import { graphGetWithToken, graphPost, waitForContainer } from "./http";

/**
 * Keep the business footer (Vietnamese hashtags, phone/Zalo and addresses)
 * intact. Only shorten the Vietnamese body to fit Threads' 500-code-point cap.
 */
export function fitThreadsCaption(caption: string, maxLength = 500): string {
  const normalized = caption.trim();
  const chars = Array.from(normalized);
  if (chars.length <= maxLength) return normalized;

  // Our social caption format is body, then hashtag/contact footer. The last
  // two blocks are preserved verbatim so contact details are never clipped.
  const blocks = normalized.split(/\n\s*\n/u);
  const footerBlocks: string[] = [];
  while (blocks.length > 1) {
    const candidate = blocks[blocks.length - 1];
    if (/^#/.test(candidate) || /(?:\+?\d[\d\s().-]{6,}|\b(?:Zalo|ADD\d*|Địa chỉ|Hotline|Điện thoại)\s*[:：])/iu.test(candidate)) {
      footerBlocks.unshift(blocks.pop()!);
    } else break;
  }
  const footer = footerBlocks.join("\n\n");
  const footerLength = Array.from(footer).length;
  const separatorLength = footer ? 2 : 0;
  const bodyBudget = maxLength - footerLength - separatorLength - 1; // ellipsis
  if (bodyBudget < 80) {
    throw new Error(`Phần hashtag/địa chỉ/số điện thoại dài ${footerLength} ký tự, không đủ chỗ trong giới hạn ${maxLength} ký tự của Threads. Không tự cắt thông tin liên hệ.`);
  }

  const body = blocks.join("\n\n").trim();
  const bodyChars = Array.from(body);
  const head = bodyChars.slice(0, bodyBudget).join("");
  const sentenceBreaks = [...head.matchAll(/[.!?…](?=\s|$)/gu)];
  const sentenceEnd = sentenceBreaks.length ? sentenceBreaks[sentenceBreaks.length - 1].index! + 1 : -1;
  let cutAt = sentenceEnd >= Math.min(100, Math.floor(bodyBudget * 0.55)) ? sentenceEnd : -1;
  if (cutAt < 0) {
    const lastSpace = head.lastIndexOf(" ");
    cutAt = lastSpace >= Math.floor(bodyBudget * 0.65) ? lastSpace : bodyBudget;
  }
  const shortenedBody = `${bodyChars.slice(0, cutAt).join("").trimEnd()}…`;
  return [shortenedBody, footer].filter(Boolean).join("\n\n");
}


/**
 * Select one Threads Topic Tag from the actual post copy.
 * The tag is sent only on the parent CAROUSEL container, never on child items.
 * A campaign-level `threads.topicTag` remains an explicit override.
 */
export function selectThreadsTopicTag(caption: string, campaign = ""): string {
  const normalized = caption
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("vi")
    .replace(/đ/g, "d");

  const rules: Array<{ tag: string; patterns: RegExp[] }> = [
    {
      tag: "FortuneCookies",
      patterns: [/fortune\s*cookies?/u, /banh quy may man/u, /loi chuc trong banh/u],
    },
    {
      tag: "Quatet",
      patterns: [/tet/u, /tet nguyen dan/u, /lunar new year/u, /chinese new year/u, /qua tet/u, /li xi/u],
    },
    {
      tag: "DecoratedCookies",
      patterns: [/decorated cookies?/u, /royal icing/u, /icing cookies?/u, /banh quy trang tri/u, /banh quy ve/u],
    },
    {
      tag: "BanhQuyHandmade",
      patterns: [/handmade cookies?/u, /banh quy handmade/u, /banh quy thu cong/u],
    },
    {
      tag: "QuaTang",
      patterns: [/qua tang/u, /gift box/u, /gifting/u, /qua bieu/u, /hop qua/u],
    },
    {
      tag: "BanhQuy",
      patterns: [/cookies?/u, /banh quy/u, /biscuit/u],
    },
  ];

  for (const rule of rules) {
    if (rule.patterns.some(pattern => pattern.test(normalized))) return rule.tag;
  }

  if (campaign.toLocaleLowerCase("vi").includes("tet")) return "Quatet";
  return "BanhQuy";
}

function validateTopicTag(tag: string): string {
  const value = tag.trim().replace(/^#/, "");
  if (!value) throw new Error("Threads topic_tag đang rỗng.");
  if (Array.from(value).length > 50 || /[.&]/u.test(value)) {
    throw new Error(`Threads topic_tag không hợp lệ: "${value}". Tag phải dài 1–50 ký tự và không chứa dấu chấm hoặc &.`);
  }
  return value;
}

export async function publishThreadsCarousel(
  imageUrls: string[],
  caption: string,
  topicTag?: string,
): Promise<string> {
  if (imageUrls.length < 2 || imageUrls.length > 20) {
    throw new Error(`Threads carousel cần 2–20 ảnh; batch hiện có ${imageUrls.length} ảnh.`);
  }
  const threadsCaption = fitThreadsCaption(caption);
  const textLength = Array.from(threadsCaption).length;
  if (threadsCaption !== caption.trim()) {
    console.log(`ℹ️ Threads dùng caption riêng: ${Array.from(caption.trim()).length} → ${textLength} ký tự; caption Facebook không thay đổi.`);
  }
  const token = env("THREADS_ACCESS_TOKEN");
  const base = threadsApiBase();
  const childIds: string[] = [];

  for (const imageUrl of imageUrls) {
    const child = await graphPost(`${base}/me/threads`, {
      media_type: "IMAGE",
      image_url: imageUrl,
      is_carousel_item: true,
      access_token: token,
    });
    if (!child.id) throw new Error("Threads không trả về ID ảnh carousel.");
    const childId = String(child.id);

    // Threads can return a child container ID before the image is ready.
    // Wait for every IMAGE container to reach FINISHED before referencing it
    // from the parent CAROUSEL; otherwise Meta may reject children as invalid,
    // missing, or expired (code 100 / subcode 4279004).
    await waitForContainer(id => `${base}/${id}`, childId, token, "Threads");
    childIds.push(childId);
  }

  const fields: Record<string, string> = {
    media_type: "CAROUSEL",
    children: childIds.join(","),
    text: threadsCaption,
    access_token: token,
  };
  if (topicTag?.trim()) {
    fields.topic_tag = validateTopicTag(topicTag);
    console.log(`🏷️ Threads Topic Tag: ${fields.topic_tag}`);
  }

  let container: Record<string, unknown>;
  try {
    container = await graphPost(`${base}/me/threads`, fields);
  } catch (error) {
    // Topic tags are optional metadata. If Meta rejects the tag on this
    // carousel request, retry container creation once without the tag.
    // A failed container-creation request has not published a post, so this
    // fallback cannot duplicate a live post.
    if (!fields.topic_tag || !/invalid parameter|topic_tag|topic tag/i.test(String(error))) {
      throw error;
    }
    console.warn(`⚠️ Threads không chấp nhận topic_tag "${fields.topic_tag}" cho carousel này.`);
    console.warn("↪️ Thử tạo lại carousel không có Topic Tag để không làm mất bài đăng.");
    const fallbackFields = { ...fields };
    delete fallbackFields.topic_tag;
    container = await graphPost(`${base}/me/threads`, fallbackFields);
  }
  if (!container.id) throw new Error("Threads không trả về ID carousel container.");
  const containerId = String(container.id);

  await waitForContainer(id => `${base}/${id}`, containerId, token, "Threads");
  const published = await graphPost(`${base}/me/threads_publish`, {
    creation_id: containerId,
    access_token: token,
  });
  if (!published.id) throw new Error("Threads không trả về ID bài đã đăng.");
  return String(published.id);
}


/** Best-effort lookup after publish. A lookup failure must never trigger a duplicate retry. */
export async function getThreadsPostPermalink(postId: string): Promise<string | undefined> {
  const token = env("THREADS_ACCESS_TOKEN");
  const data = await graphGetWithToken(`${threadsApiBase()}/${encodeURIComponent(postId)}?fields=id,permalink,timestamp,username,text`, token);
  return typeof data.permalink === "string" && data.permalink ? data.permalink : undefined;
}
