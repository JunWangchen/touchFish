/*
 * @Description: Bilibili API 调用
 */
import axios from "axios";
import { getOrSetCookie, buildCommonHeaders } from "../utils/apiUtils";
import { getConfigByKey } from "../core/config";
import { showError } from "../utils/errorMessage";
import { fetchMediaAudio, isAllowedMediaAudioUrl } from "../utils/fetchMediaAudio";
import { parseDashAudioIndex } from "../utils/dashAudioIndex";
import type { DashAudioIndex } from "../../types/bilibiliAudio";
// import * as cheerio from "cheerio";

axios.defaults.timeout = 10000;

export const BILIBILI_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// 访客指纹缓存：缺少 buvid3 时 B 站会直接把请求判定为风控（412）
let buvidCookieCache: { value: string; expireAt: number } | null = null;

const getBuvidCookie = async (force = false): Promise<string> => {
  if (!force && buvidCookieCache && buvidCookieCache.expireAt > Date.now()) {
    return buvidCookieCache.value;
  }
  try {
    const res = await axios.get(
      "https://api.bilibili.com/x/frontend/finger/spi",
      {
        headers: {
          "User-Agent": BILIBILI_UA,
          Referer: "https://www.bilibili.com/",
          Origin: "https://www.bilibili.com",
        },
        timeout: 8000,
      },
    );
    const b3 = String(res.data?.data?.b_3 || "");
    const b4 = String(res.data?.data?.b_4 || "");
    if (!b3) return "";
    const buvid3 = b3.endsWith("infoc") ? b3 : `${b3}infoc`;
    const value = [`buvid3=${buvid3}`, b4 && `buvid4=${b4}`]
      .filter(Boolean)
      .join("; ");
    buvidCookieCache = { value, expireAt: Date.now() + 12 * 60 * 60 * 1000 };
    return value;
  } catch (error: any) {
    console.warn("[bilibili] 获取访客指纹失败:", error?.message || error);
    return "";
  }
};

// 只补充 Cookie 中缺失的字段，已有字段保持原样
const mergeMissingCookies = (cookie: string, extra: string): string => {
  if (!extra) return cookie;
  const exist = new Set(
    String(cookie || "")
      .split(";")
      .map((item) => item.trim().split("=")[0])
      .filter(Boolean),
  );
  const additions = extra
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => !exist.has(item.split("=")[0]));
  if (additions.length === 0) return cookie;
  const base = String(cookie || "").trim();
  const merged = [...(base ? base.split(";").map((i) => i.trim()) : []), ...additions];
  return merged.filter(Boolean).join("; ");
};

// 用新的指纹字段覆盖 Cookie 中的同名字段
const overrideCookies = (cookie: string, overrides: string): string => {
  if (!overrides) return cookie;
  const overrideItems = overrides
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
  const overrideNames = new Set(overrideItems.map((item) => item.split("=")[0]));
  const kept = String(cookie || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => !overrideNames.has(item.split("=")[0]));
  return [...kept, ...overrideItems].join("; ");
};

export const getOrSetBilibiliCookie = async () => {
  return await getOrSetCookie("bilibiliCookie", "请输入B站的cookie");
};

export const getBilibiliHeaders = async (
  extraHeaders: Record<string, string> = {},
  options: { refreshBuvid?: boolean } = {},
) => {
  const cookie = (await getOrSetBilibiliCookie()) as string;
  let cookieHeader = cookie;
  if (options.refreshBuvid) {
    // 412 后强制换一套匿名指纹，避免继续使用被风控标记的 buvid
    const fresh = await getBuvidCookie(true);
    if (fresh) cookieHeader = overrideCookies(cookie, fresh);
  } else if (cookie && !/(?:^|;\s*)buvid3=/.test(cookie)) {
    cookieHeader = mergeMissingCookies(cookie, await getBuvidCookie());
  }
  return buildCommonHeaders(cookieHeader, {
    Referer: "https://www.bilibili.com/",
    Origin: "https://www.bilibili.com",
    "User-Agent": BILIBILI_UA,
    Accept: "*/*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    ...extraHeaders,
  });
};

/**
 * 生成登录二维码
 * https://passport.bilibili.com/x/passport-login/web/qrcode/generate
 */
export const generateQRCode = async () => {
  try {
    console.log("[generateQRCode] 开始请求二维码");
    const res = await axios.get(
      "https://passport.bilibili.com/x/passport-login/web/qrcode/generate",
      {
        timeout: 10000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Referer: "https://www.bilibili.com",
        },
      }
    );
    console.log("[generateQRCode] 请求成功:", res.data);
    return {
      data: {
        code: res.data.code,
        message: res.data.message,
        data: res.data.data,
      },
    };
  } catch (error: any) {
    console.error("[generateQRCode] Error:", error.message);
    return {
      data: {
        code: -1,
        message: error.message || "获取二维码失败",
        data: null,
      },
    };
  }
};

/**
 * 轮询二维码登录状态
 * https://passport.bilibili.com/x/passport-login/web/qrcode/poll
 */
export const pollQRCode = async (qrcode_key: string) => {
  try {
    const res = await axios.get(
      "https://passport.bilibili.com/x/passport-login/web/qrcode/poll",
      {
        params: { qrcode_key },
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Referer: "https://www.bilibili.com",
        },
      }
    );

    const responseData = res.data;
    const code = responseData.data?.code;

    // 登录成功，提取完整cookie
    if (code === 0) {
      const setCookies = res.headers["set-cookie"];
      let fullCookie = "";

      if (setCookies && Array.isArray(setCookies)) {
        // 提取所有必要的cookie字段
        const cookieFields = [
          "SESSDATA",
          "bili_jct",
          "DedeUserID",
          "DedeUserID__ckMd5",
          "sid",
          "buvid3",
          "buvid4",
          "b_nut",
        ];
        const extractedCookies: string[] = [];

        for (const cookieStr of setCookies) {
          for (const field of cookieFields) {
            const match = cookieStr.match(new RegExp(`${field}=([^;]+)`));
            if (match && !extractedCookies.some((c) => c.startsWith(`${field}=`))) {
              extractedCookies.push(`${field}=${match[1]}`);
            }
          }
        }
        fullCookie = extractedCookies.join("; ");
      }

      return {
        data: {
          code: 0,
          message: "登录成功",
          data: {
            status: "success",
            cookie: fullCookie,
          },
        },
      };
    }

    // 二维码已扫码但未确认
    if (code === 86090) {
      return {
        data: {
          code: 0,
          message: "已扫码",
          data: {
            status: "scanning",
          },
        },
      };
    }

    // 二维码已过期
    if (code === 86038) {
      return {
        data: {
          code: 0,
          message: "二维码已过期",
          data: {
            status: "timeout",
          },
        },
      };
    }

    // 其他状态
    return {
      data: {
        code: 0,
        message: responseData.message,
        data: {
          status: "pending",
        },
      },
    };
  } catch (error: any) {
    showError(`轮询登录状态失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: {
          status: "failed",
        },
      },
    };
  }
};

/**
 * 获取用户信息
 * https://api.bilibili.com/x/web-interface/nav
 */
export const getLoginUserInfo = async (cookie: string) => {
  try {
    const res = await axios.get("https://api.bilibili.com/x/web-interface/nav", {
      headers: buildCommonHeaders(cookie, {
        Referer: "https://www.bilibili.com/",
        Origin: "https://www.bilibili.com",
      }),
    });

    if (res.data.code === 0) {
      const { face, uname, mid, level_info } = res.data.data;
      return {
        code: 0,
        data: {
          mid,
          uname,
          face,
          level: level_info?.current_level,
        },
      };
    }

    return {
      code: res.data.code,
      message: res.data.message,
      data: null,
    };
  } catch (error: any) {
    return {
      code: -1,
      message: error.message,
      data: null,
    };
  }
};

/**
 * 获取热门视频列表
 * https://api.bilibili.com/x/web-interface/popular
 */
export const getPopular = async (pn: number = 1) => {
  try {
    return await axios.get(
      `https://api.bilibili.com/x/web-interface/popular`,
      {
        params: { pn, ps: 20 },
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站热门失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { list: [], no_more: false },
      },
    };
  }
};

/**
 * 获取直播模块数据 (新接口)
 * https://api.live.bilibili.com/xlive/web-interface/v1/index/getList?platform=web
 */
export const getLiveIndexList = async () => {
  try {
    return await axios.get(
      `https://api.live.bilibili.com/xlive/web-interface/v1/index/getList?platform=web`,
      {
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站直播模块数据失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { room_list: [] },
      },
    };
  }
};

/**
 * 获取直播列表
 * https://api.live.bilibili.com/room/v3/area/getRoomList
 */
export const getLiveList = async (page: number = 1) => {
  try {
    return await axios.get(
      `https://api.live.bilibili.com/room/v3/area/getRoomList`,
      {
        params: {
          page,
          page_size: 20,
          sort_type: "online",
        },
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站直播失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { list: [], has_more: false },
      },
    };
  }
};

/**
 * 获取关注的直播列表
 * https://api.live.bilibili.com/xlive/web-ucenter/v1/xfetter/FeedList
 */
export const getFollowedLiveList = async (
  page: number = 1,
  pageSize: number = 50,
) => {
  try {
    const cookie = getConfigByKey("bilibiliCookie");
    if (!cookie) {
      return {
        data: {
          code: -101,
          message: "Cookie not configured",
          data: { list: [] },
        },
      };
    }

    return await axios.get(
      `https://api.live.bilibili.com/xlive/web-ucenter/v1/xfetter/FeedList`,
      {
        params: {
          page,
          page_size: pageSize,
          platform: "web",
        },
        headers: buildCommonHeaders(cookie, {
          Referer: "https://live.bilibili.com/",
          Origin: "https://live.bilibili.com",
        }),
      },
    );
  } catch (error: any) {
    return {
      data: {
        code: -1,
        message: error.message,
        data: { list: [] },
      },
    };
  }
};

/**
 * 获取直播间真实流地址 (HLS/m3u8格式)
 * https://api.live.bilibili.com/room/v1/Room/playUrl
 */
export const getLivePlayUrl = async (roomId: number, qn: number = 10000) => {
  try {
    const playInfoRes = await axios.get(
      `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo`,
      {
        params: {
          room_id: roomId,
          protocol: "0,1",
          format: "0,1,2",
          codec: "0",
          qn,
          platform: "android",
        },
        headers: await getBilibiliHeaders({
          Referer: "https://live.bilibili.com/",
          Origin: "https://live.bilibili.com",
        }),
      },
    );

    const playurl = playInfoRes.data?.data?.playurl_info?.playurl;
    const streams: any[] = playurl?.stream ?? [];

    const resolveStreamUrl = (protocolName: string, preferredFormat?: string) => {
      const stream = streams.find((item) => item.protocol_name === protocolName);
      if (!stream) return "";

      const format =
        stream.format?.find((item: any) => item.format_name === preferredFormat) ??
        stream.format?.[0];
      const codec =
        format?.codec?.find((item: any) => item.codec_name === "avc") ??
        format?.codec?.[0];
      const urlInfo = codec?.url_info?.[0];

      if (!codec?.base_url || !urlInfo?.host) {
        return "";
      }

      return `${urlInfo.host}${codec.base_url}${urlInfo.extra ?? ""}`;
    };

    const streamUrl =
      resolveStreamUrl("http_hls", "fmp4") ||
      resolveStreamUrl("http_hls") ||
      resolveStreamUrl("http_stream");

    if (!streamUrl) {
      throw new Error(playInfoRes.data?.message || "未找到可用直播流");
    }

    return {
      data: {
        code: 0,
        message: "success",
        ttl: 1,
        data: {
          from: "live",
          result: "success",
          quality: qn,
          format: streamUrl.includes(".m3u8") ? "hls" : "flv",
          timelength: 0,
          durl: [
            {
              order: 1,
              length: 0,
              size: 0,
              url: streamUrl,
              backup_url: null,
            },
          ],
          support_formats: [],
        },
      },
    };

  } catch (error: any) {
    showError(`获取直播流地址失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 获取推荐视频列表
 * https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd
 */
export const getRecommend = async () => {
  try {
    return await axios.get(
      `https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?web_location=1430650&y_num=5&fresh_type=3&feed_version=V8&homepage_ver=1&ps=10&last_y_num=5&screen=2010-595`,
      {
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站推荐失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { item: [] },
      },
    };
  }
};

/**
 * 获取动态列表
 * https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all?type=video&page=1
 */
export const getDynamic = async (page: number = 1, offset?: string) => {
  try {
    let url = `https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all?type=video&platform=web&page=${page}`;
    if (offset) {
      url += `&timezone_offset=-480&offset=${offset}`;
    }
    return await axios.get(url, {
      headers: await getBilibiliHeaders(),
    });
  } catch (error: any) {
    showError(`获取B站动态失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { items: [], has_more: false },
      },
    };
  }
};

/**
 * 获取待看列表
 * https://api.bilibili.com/x/v2/history/toview/web?pn=1&ps=20
 */
export const getWatchLater = async (
  page: number = 1,
  pageSize: number = 20,
) => {
  try {
    return await axios.get(
      `https://api.bilibili.com/x/v2/history/toview/web?pn=${page}&ps=${pageSize}`,
      {
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站待看失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { count: 0, list: [] },
      },
    };
  }
};

/**
 * 从 cookie 中解析用户 ID (DedeUserID)
 */
const getUserIdFromCookie = (cookie: string): string | null => {
  const match = cookie.match(/DedeUserID=(\d+)/);
  return match ? match[1] : null;
};

/**
 * 获取收藏夹列表
 * https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=xxx
 */
export const getFavoriteFolders = async () => {
  try {
    const cookie = (await getOrSetBilibiliCookie()) as string;
    const userId = getUserIdFromCookie(cookie);
    if (!userId) {
      showError("无法从 Cookie 中获取用户 ID，请确保 Cookie 包含 DedeUserID");
      return {
        data: {
          code: -1,
          message: "无法获取用户 ID",
          data: { count: 0, list: [] },
        },
      };
    }
    return await axios.get(
      `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${userId}`,
      {
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站收藏夹失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { count: 0, list: [] },
      },
    };
  }
};

/**
 * 获取收藏夹详情（视频列表）
 * https://api.bilibili.com/x/v3/fav/resource/list?media_id=xxx&pn=1&ps=36
 */
export const getFavoriteDetail = async (
  mediaId: number,
  page: number = 1,
  pageSize: number = 20,
) => {
  try {
    return await axios.get(
      `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${mediaId}&pn=${page}&ps=${pageSize}`,
      {
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取B站收藏夹详情失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { medias: [], has_more: false },
      },
    };
  }
};

/**
 * 从 cookie 中解析 CSRF Token (bili_jct)
 */
const getCsrfFromCookie = (cookie: string): string | null => {
  const match = cookie.match(/bili_jct=([^;]+)/);
  return match ? match[1] : null;
};

/**
 * 加入待看
 * https://api.bilibili.com/x/v2/history/toview/add
 */
export const addToWatchLater = async (bvid: string) => {
  try {
    const cookie = (await getOrSetBilibiliCookie()) as string;
    const csrf = getCsrfFromCookie(cookie);
    if (!csrf) {
      showError("无法从 Cookie 中获取 CSRF Token，请确保 Cookie 包含 bili_jct");
      return {
        data: {
          code: -1,
          message: "无法获取 CSRF Token",
        },
      };
    }
    return await axios.post(
      "https://api.bilibili.com/x/v2/history/toview/add",
      `bvid=${bvid}&csrf=${csrf}`,
      {
        headers: {
          ...(await getBilibiliHeaders()),
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );
  } catch (error: any) {
    showError(`加入待看失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
      },
    };
  }
};

/**
 * 获取视频播放链接
 * https://api.bilibili.com/x/player/wbi/playurl
 */
export const getPlayUrl = async (bvid: string, cid: number) => {
  try {
    let finalCid = cid;
    // 如果没有cid，尝试获取
    if (!finalCid) {
      const infoRes = await getVideoInfo(bvid);
      if (infoRes.data?.code === 0 && infoRes.data?.data?.cid) {
        finalCid = infoRes.data.data.cid;
      } else {
        return {
          data: {
            code: -1,
            message: "无法获取视频CID",
            data: null,
          },
        };
      }
    }

    const requestPlayUrl = async (target: string, refreshBuvid = false) =>
      axios.get(target, {
        headers: await getBilibiliHeaders({}, { refreshBuvid }),
      });

    const requestWithRetry = async (target: string) => {
      try {
        return await requestPlayUrl(target);
      } catch (error: any) {
        // B 站风控返回 412 时，换一份访客指纹退避重试一次
        if (error?.response?.status !== 412) throw error;
        await new Promise((resolve) => setTimeout(resolve, 800));
        return requestPlayUrl(target, true);
      }
    };

    // 不同视频对 platform 的兼容性不同：
    // - html5 能返回移动端直链，但部分官方/特殊视频会直接返回 -404「啥都木有」
    // - web + fnval=0 稳定返回 durl（完整音视频 mp4）
    const tryAllCandidates = async (targetCid: number) => {
      const candidates = [
        `https://api.bilibili.com/x/player/wbi/playurl?bvid=${bvid}&cid=${targetCid}&qn=112&platform=html5&high_quality=1`,
        `https://api.bilibili.com/x/player/wbi/playurl?bvid=${bvid}&cid=${targetCid}&qn=112&fnval=0&fnver=0&fourk=1&platform=web`,
      ];

      let lastResponse: any = null;
      for (const target of candidates) {
        console.log("获取视频播放链接", target);
        let response;
        try {
          response = await requestWithRetry(target);
        } catch (error: any) {
          console.warn("播放地址请求失败:", target, error?.message);
          lastResponse = {
            data: { code: -1, message: error?.message || "请求播放地址失败", data: null },
          };
          continue;
        }

        const payload = response.data;
        console.log(
          "播放地址返回:",
          target.includes("platform=web") ? "web" : "html5",
          "code=",
          payload?.code,
          "message=",
          payload?.message,
          "durl=",
          payload?.data?.durl?.length ?? 0,
        );

        if (payload?.data?.code === -412 || payload?.code === -412) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          const retried = await requestPlayUrl(target, true);
          if (retried.data?.data?.durl?.[0]?.url) {
            response = retried;
          }
        }

        if (response.data?.data?.durl?.[0]?.url) {
          return response;
        }
        lastResponse = response;
      }
      return lastResponse;
    };

    let response = await tryAllCandidates(finalCid);

    // 列表里的 cid 可能过期（合集/分P 改版），用最新视频详情再试一次
    if (!response?.data?.data?.durl?.[0]?.url && /^BV/i.test(bvid)) {
      const infoRes = await getVideoInfo(bvid);
      const freshCid = infoRes.data?.data?.cid;
      if (freshCid && freshCid !== finalCid) {
        console.log("播放失败，使用最新 cid 重试:", freshCid);
        const retried = await tryAllCandidates(freshCid);
        if (retried?.data?.data?.durl?.[0]?.url) {
          finalCid = freshCid;
          response = retried;
        }
      }
    }

    if (response?.data?.data) {
      response.data.data.cid = finalCid;
    }
    return (
      response ?? {
        data: { code: -1, message: "获取视频播放链接失败", data: null },
      }
    );
  } catch (error: any) {
    showError(`获取视频播放链接失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

interface DashAudio {
  codecs: string;
  bandwidth: number;
  baseUrl?: string;
  base_url?: string;
  backupUrl?: string[];
  backup_url?: string[];
  SegmentBase?: { Initialization: string; indexRange: string };
  segment_base?: { initialization: string; index_range: string };
}

const BILIBILI_AUDIO_CDNS = ["bilivideo.com", "bilivideo.cn"];

function filterAudioUrls(candidates: unknown[]): string[] {
  const urls = candidates.filter((candidate): candidate is string => {
    if (typeof candidate !== "string") return false;
    try {
      return isAllowedMediaAudioUrl(new URL(candidate), BILIBILI_AUDIO_CDNS);
    } catch {
      return false;
    }
  });
  return [...new Set(urls)].slice(0, 2);
}

export async function getVideoAudio(bvid: string, cid: number): Promise<DashAudioIndex> {
  if (!/^BV[\da-z]{10}$/i.test(bvid) || !Number.isSafeInteger(cid) || cid <= 0) {
    throw new Error("缺少有效的 B 站视频分 P 信息");
  }

  const headers = await getBilibiliHeaders();
  const { data } = await axios.get<{
    code: number;
    data?: { dash?: { audio?: DashAudio[] } };
  }>("https://api.bilibili.com/x/player/playurl", {
    params: { bvid, cid, qn: 16, fnval: 16 },
    headers,
  });
  const tracks = data.data?.dash?.audio?.filter((item) => item.codecs?.startsWith("mp4a."));
  if (data.code !== 0 || !tracks?.length) throw new Error("B 站没有返回可用的 AAC 音轨");
  const playable = tracks.sort((a, b) => b.bandwidth - a.bandwidth)
    .map((track) => ({ track, urls: filterAudioUrls([
      track.baseUrl, track.base_url, ...(track.backupUrl ?? []), ...(track.backup_url ?? []),
    ]) }))
    .find(({ urls }) => urls.length > 0);
  if (!playable) throw new Error("B 站没有返回可用的音轨 CDN 地址");
  const { track, urls } = playable;

  const init = (track.SegmentBase?.Initialization ?? track.segment_base?.initialization ?? "").split("-").map(Number);
  const index = (track.SegmentBase?.indexRange ?? track.segment_base?.index_range ?? "").split("-").map(Number);
  if (init.length !== 2 || index.length !== 2 || init[0] !== 0 ||
      ![...init, ...index].every(Number.isSafeInteger) || init[1] <= 0 || index[0] <= init[1] || index[1] < index[0]) {
    throw new Error("B 站音轨没有可用的初始化或索引范围");
  }

  const header = await getVideoAudioRange(urls, 0, index[1]);
  return {
    urls,
    initialization: header.subarray(0, init[1] + 1).toString("base64"),
    segments: parseDashAudioIndex(header.subarray(index[0]), index[0]),
  };
}

export async function getVideoAudioRange(urls: string[], start: number, end: number): Promise<Buffer> {
  if (!Array.isArray(urls) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end < start || end - start >= 2 * 1024 * 1024) {
    throw new Error("B 站音轨请求范围无效");
  }
  let failure: unknown;
  for (const url of filterAudioUrls(urls)) {
    try {
      return await fetchMediaAudio(url, BILIBILI_AUDIO_CDNS, {
        headers: { Referer: "https://www.bilibili.com/" },
        signal: AbortSignal.timeout(9_000),
        range: { start, end },
      });
    } catch (error) {
      failure = error;
    }
  }
  throw failure ?? new Error("B 站没有返回有效的音轨地址");
}

/**
 * 移除稍后再看
 * https://api.bilibili.com/x/v2/history/toview/del
 */
export const delWatchLater = async (avid: string, csrf: string) => {
  try {
    return await axios.post(
      "https://api.bilibili.com/x/v2/history/toview/del",
      `view_only=1&csrf=${csrf}&aid=${avid}`,
      {
        headers: {
          ...(await getBilibiliHeaders()),
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );
  } catch (error: any) {
    showError(`移除待看失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
      },
    };
  }
};

/**
 * 获取视频详情（用于获取cid）
 * https://api.bilibili.com/x/web-interface/view
 */
export const getVideoInfo = async (bvid: string) => {
  try {
    const url = `https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`;
    const request = async (refreshBuvid = false) =>
      axios.get(url, {
        headers: await getBilibiliHeaders({}, { refreshBuvid }),
      });
    try {
      return await request();
    } catch (error: any) {
      // 搜索结果播放时会立刻补全 cid，容易触发 412，换指纹重试一次
      if (error?.response?.status !== 412) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800));
      return await request(true);
    }
  } catch (error: any) {
    showError(`获取视频详情失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 获取视频弹幕 (Artplayer format)
 * https://api.bilibili.com/x/v1/dm/list.so
 */
export const getDanmaku = async (cid: number) => {
  if (!cid) {
    return {
      data: {
        code: -1,
        message: "无效CID",
        data: "",
      },
    };
  }

  const url = `https://api.bilibili.com/x/v1/dm/list.so?oid=${cid}`;
  const requestDanmaku = async (refreshBuvid = false) => {
    const headers = await getBilibiliHeaders(
      { Referer: "https://www.bilibili.com/" },
      { refreshBuvid },
    );
    return axios.get(url, {
      headers,
      responseType: "text", // XML is text
    });
  };

  try {
    let response;
    try {
      response = await requestDanmaku();
    } catch (error: any) {
      // 412 是风控而非永久失败：刷新访客指纹后退避重试一次
      if (error?.response?.status !== 412) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800));
      response = await requestDanmaku(true);
    }

    const xml = String(response.data || "");
    // 风控可能以 200 返回 HTML 拦截页，这种内容不要交给弹幕插件
    if (!xml.includes("<d ") && !xml.includes("<d=") && !xml.includes("<d>")) {
      return { data: { code: 0, data: "" } };
    }

    return {
      data: {
        code: 0,
        // eslint-disable-next-line no-control-regex
        data: xml.replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, ""),
      },
    };
  } catch (error: any) {
    // 弹幕属于非关键能力，失败只记录日志，不打断播放
    console.warn(
      `[bilibili] 获取弹幕失败(cid=${cid}):`,
      error?.message || error,
    );
    return {
      data: {
        code: -1,
        message: error?.message || "获取弹幕失败",
        data: "", // Return empty string on error
      },
    };
  }
};

/**
 * 搜索视频
 * https://api.bilibili.com/x/web-interface/wbi/search/all/v2?keyword=xxx
 */
export const searchAll = async (keyword: string, page: number = 1) => {
  try {
    const response = await axios.get(
      `https://api.bilibili.com/x/web-interface/wbi/search/all/v2`,
      {
        params: {
          keyword,
          page,
        },
        headers: await getBilibiliHeaders(),
      },
    );
    return response;
  } catch (error: any) {
    showError(`搜索失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 搜索影视（真人剧/电影等）
 * 聚合搜索只返回番剧时，单独补一次 media_ft
 * https://api.bilibili.com/x/web-interface/search/type
 */
export const searchMediaFt = async (keyword: string, page: number = 1) => {
  try {
    const request = async (refreshBuvid = false) =>
      axios.get("https://api.bilibili.com/x/web-interface/search/type", {
        params: {
          search_type: "media_ft",
          keyword,
          page,
        },
        headers: await getBilibiliHeaders({}, { refreshBuvid }),
      });

    let response;
    try {
      response = await request();
    } catch (error: any) {
      if (error?.response?.status !== 412) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800));
      response = await request(true);
    }
    return response;
  } catch (error: any) {
    showError(`搜索影视失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { result: [] },
      },
    };
  }
};

/**
 * 获取番剧推荐列表
 * https://api.bilibili.com/pgc/season/index/result
 */
export const getBangumiRecommend = async (
  page: number = 1,
  pageSize: number = 20,
  seasonType: number = 1,
) => {
  try {
    return await axios.get(
      "https://api.bilibili.com/pgc/season/index/result",
      {
        params: {
          season_type: seasonType,
          type: 1,
          page,
          pagesize: pageSize,
          season_version: -1,
          spoken_language_type: -1,
          area: -1,
          is_finish: -1,
          copyright: -1,
          season_status: -1,
          season_month: -1,
          year: -1,
          style_id: -1,
          order: 3,
          sort: 0,
        },
        headers: await getBilibiliHeaders(),
      },
    );
  } catch (error: any) {
    showError(`获取番剧推荐失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: { list: [], has_next: 0 },
      },
    };
  }
};

/**
 * 获取番剧详情与分集列表
 * https://api.bilibili.com/pgc/view/web/season
 */
export const getBangumiSeason = async (seasonId: number) => {
  try {
    return await axios.get("https://api.bilibili.com/pgc/view/web/season", {
      params: { season_id: seasonId },
      headers: await getBilibiliHeaders({
        Referer: `https://www.bilibili.com/bangumi/play/ss${seasonId}`,
      }),
    });
  } catch (error: any) {
    showError(`获取番剧详情失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        result: null,
      },
    };
  }
};

/**
 * 获取番剧正片播放地址
 * https://api.bilibili.com/pgc/player/web/playurl
 */
export const getBangumiPlayUrl = async (
  bvid: string,
  cid: number,
  epId?: number,
) => {
  try {
    const referer = epId
      ? `https://www.bilibili.com/bangumi/play/ep${epId}`
      : "https://www.bilibili.com/";
    const params = {
      // 部分番剧分集没有 bvid，只传 cid + ep_id 即可
      ...(bvid ? { bvid } : {}),
      cid,
      ep_id: epId,
      qn: 64,
      fnval: 0,
      fourk: 0,
      platform: "web",
    };

    const requestPlayUrl = async (refreshBuvid = false) =>
      axios.get("https://api.bilibili.com/pgc/player/web/playurl", {
        params,
        headers: await getBilibiliHeaders({ Referer: referer }, { refreshBuvid }),
      });

    let response;
    try {
      response = await requestPlayUrl();
    } catch (error: any) {
      if (error?.response?.status !== 412) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800));
      response = await requestPlayUrl(true);
    }

    const payload = response.data?.result || response.data?.data;
    if (payload) {
      payload.cid = cid;
      response.data.data = payload;
    }
    return response;
  } catch (error: any) {
    showError(`获取番剧播放地址失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 获取用户上传的视频列表
 * https://api.bilibili.com/x/series/recArchivesByKeywords?mid=xxx&keywords&pn=1
 */
export const getUserVideos = async (mid: number, page: number = 1) => {
  try {
    const response = await axios.get(
      `https://api.bilibili.com/x/series/recArchivesByKeywords`,
      {
        params: {
          mid,
          keywords: "",
          pn: page,
        },
        headers: await getBilibiliHeaders(),
      },
    );
    return response;
  } catch (error: any) {
    showError(`获取用户视频失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 获取用户卡片信息
 * https://api.bilibili.com/x/web-interface/card?mid=xxx
 */
export const getUserCard = async (mid: number) => {
  try {
    const response = await axios.get(
      `https://api.bilibili.com/x/web-interface/card`,
      {
        params: { mid },
        headers: await getBilibiliHeaders(),
      },
    );
    return response;
  } catch (error: any) {
    showError(`获取用户信息失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
        data: null,
      },
    };
  }
};

/**
 * 关注/取消关注用户
 * https://api.bilibili.com/x/relation/modify
 * act: 1=关注, 2=取消关注
 */
export const modifyRelation = async (fid: number, act: 1 | 2) => {
  try {
    const cookie = (await getOrSetBilibiliCookie()) as string;
    const csrf = cookie.match(/bili_jct=([^;]+)/)?.[1] || "";
    if (!csrf) {
      return {
        data: {
          code: -1,
          message: "无法获取CSRF Token",
        },
      };
    }
    const response = await axios.post(
      "https://api.bilibili.com/x/relation/modify",
      `fid=${fid}&act=${act}&csrf=${csrf}`,
      {
        headers: {
          ...(await getBilibiliHeaders()),
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );
    return response;
  } catch (error: any) {
    showError(`${act === 1 ? "关注" : "取消关注"}失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
      },
    };
  }
};

/**
 * 上报视频播放心跳 (心跳/播放历史)
 * https://api.bilibili.com/x/click-interface/web/heartbeat
 */
export const reportHeartbeat = async (params: {
  aid?: number;
  bvid: string;
  cid: number;
  played_time: number;
  realtime?: number;
  start_ts?: number;
  play_type?: number;
}) => {
  try {
    const cookie = (await getOrSetBilibiliCookie()) as string;
    const csrf = getCsrfFromCookie(cookie);
    if (!csrf) {
      return {
        data: {
          code: -1,
          message: "无法获取 CSRF Token",
        },
      };
    }

    const postData = new URLSearchParams();
    // 使用双端上报通道，platform=android 完美绕过 WBI 签名限制并 100% 记录成功
    postData.append("aid", params.aid ? params.aid.toString() : "");
    postData.append("cid", params.cid.toString());
    postData.append("progress", Math.floor(params.played_time).toString());
    postData.append("platform", "android");
    postData.append("csrf", csrf);

    const response = await axios.post(
      "https://api.bilibili.com/x/v2/history/report",
      postData.toString(),
      {
        headers: {
          ...(await getBilibiliHeaders()),
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );

    console.log(
      `[Bilibili 进度上报] aid: ${params.aid}, cid: ${params.cid}, progress: ${params.played_time}s -> B站返回:`,
      response.data
    );
    return response;
  } catch (error: any) {
    console.error(`[Bilibili 进度上报] 失败: ${error.message}`);
    return {
      data: {
        code: -1,
        message: error.message,
      },
    };
  }
};
