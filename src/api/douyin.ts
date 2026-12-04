import axios from "axios";
import { abogus } from "abogus";
import { getOrSetCookie, buildCommonHeaders } from "../utils/apiUtils";
import { signDouyinUrl } from "../utils/signature";
import { showError } from "../utils/errorMessage";
import { DouyinBrowserSearch } from "./douyinBrowserFavorites";

axios.defaults.timeout = 10000;

const browserSearch = new DouyinBrowserSearch();

export const DOUYIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";

const isPlayableDouyinFeedItem = (aweme: any) => {
  if (aweme?.video) return true;
  const rawdata = aweme?.cell_room?.rawdata;
  if (!rawdata) return false;
  try {
    const room = typeof rawdata === "string" ? JSON.parse(rawdata) : rawdata;
    const stream = room?.stream_url || {};
    const hlsMap = stream?.hls_pull_url_map || {};
    return (
      room?.status === 2 &&
      Boolean(
        hasSdkH264Hls(stream) ||
          stream?.hls_pull_url ||
          Object.values(hlsMap).some(Boolean),
      )
    );
  } catch {
    return false;
  }
};

const hasSdkH264Hls = (stream: any) => {
  const raw = stream?.live_core_sdk_data?.pull_data?.stream_data;
  if (!raw) return false;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Object.values(parsed?.data || {}).some((value: any) => {
      const main = value?.main;
      if (!main?.hls) return false;
      let params: any = {};
      try {
        params = typeof main.sdk_params === "string"
          ? JSON.parse(main.sdk_params)
          : main.sdk_params || {};
      } catch {
        return false;
      }
      const codec = String(params?.VCodec || params?.vcodec || "").toLowerCase();
      return !codec || codec === "h264" || codec === "avc";
    });
  } catch {
    return false;
  }
};

const signedGet = async (
  url: string,
  extraHeaders: Record<string, string> = {},
  skipSign = false,
) => {
  const signedUrl = skipSign ? url : signDouyinUrl(url, DOUYIN_UA);
  const headers = await getDouyinHeaders({
    "User-Agent": DOUYIN_UA,
    ...extraHeaders,
  });
  return axios.get(signedUrl, { headers });
};

const generateDouyinWebId = () =>
  Array.from({ length: 19 }, () => Math.floor(Math.random() * 10)).join("");

const getDouyinMsToken = (cookie?: string) => {
  const matched = cookie?.match(/(?:^|;\s*)msToken=([^;]+)/i)?.[1]?.trim();
  if (matched) return matched;
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  return Array.from(
    { length: 120 },
    () => chars[Math.floor(Math.random() * chars.length)],
  ).join("");
};

const liveRoomToAweme = (room: any) => ({
  aweme_id: `live-${room?.id_str || room?.id || room?.owner?.web_rid || "unknown"}`,
  aweme_type: 101,
  author: room?.owner,
  cell_room: { rawdata: JSON.stringify(room) },
  statistics: {},
});

const looksLikeDouyinLiveRoom = (value: any) =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value.owner ||
        value.web_rid ||
        value.status != null ||
        value.stream_url ||
        value.id_str ||
        value.title),
  );

const parseDouyinLiveRoom = (aweme: any) => {
  const candidates = [
    aweme?.liveRoom,
    aweme?.live_room,
    aweme?.cellRoom,
    aweme?.cell_room,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let parsed: any = candidate;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        continue;
      }
    }
    if (parsed && typeof parsed === "object") {
      const rawdata = parsed.rawdata;
      if (rawdata) {
        try {
          parsed = typeof rawdata === "string" ? JSON.parse(rawdata) : rawdata;
        } catch {
          continue;
        }
      }
      if (looksLikeDouyinLiveRoom(parsed)) return parsed;
    }
  }
  return null;
};

const findDouyinWebRid = (value: any, depth = 0): string => {
  if (!value || depth > 8) return "";
  if (typeof value === "string") {
    if (/^[{"[]/.test(value.trim())) {
      try {
        return findDouyinWebRid(JSON.parse(value), depth + 1);
      } catch {
        return "";
      }
    }
    return "";
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findDouyinWebRid(item, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof value === "object") {
    for (const key of ["webRid", "web_rid"]) {
      const candidate = (value as any)[key];
      if (typeof candidate === "string" || typeof candidate === "number") {
        return String(candidate);
      }
    }
    for (const child of Object.values(value)) {
      const found = findDouyinWebRid(child, depth + 1);
      if (found) return found;
    }
  }
  return "";
};

const getDouyinLiveWebRid = (aweme: any) => {
  const room = parseDouyinLiveRoom(aweme);
  return (
    aweme?.webRid ||
    findDouyinWebRid(aweme) ||
    room?.owner?.web_rid ||
    room?.web_rid ||
    aweme?.author?.web_rid ||
    ""
  );
};

const isDouyinLiveSearchItem = (aweme: any) =>
  Boolean(
    aweme?.liveRoom ||
      aweme?.live_room ||
      aweme?.cellRoom ||
      aweme?.cell_room ||
      aweme?.aweme_type === 101 ||
      parseDouyinLiveRoom(aweme),
  );

const hasDouyinVideoPlaySource = (aweme: any) => {
  const video = aweme?.video;
  return Boolean(
    video &&
      (video?.play_addr_h264?.url_list?.length ||
        video?.play_addr?.url_list?.length ||
        video?.play_addr_265?.url_list?.length ||
        video?.bit_rate?.length),
  );
};

export const getOrSetDouyinCookie = async () => {
  return await getOrSetCookie("douyinCookie", "请输入抖音Cookie（可在浏览器登录douyin.com后通过控制台抓取）");
};

export const getDouyinHeaders = async (extraHeaders = {}) => {
  const cookie = (await getOrSetDouyinCookie()) as string;
  return buildCommonHeaders(cookie, {
    Referer: "https://www.douyin.com/",
    Origin: "https://www.douyin.com",
    ...extraHeaders,
  });
};

/**
 * 获取抖音推荐视频流 (个性化推荐)
 * 接口: https://www.douyin.com/aweme/v1/web/tab/feed/
 */
export const getDouyinFeed = async (
  refreshIndex: number = 1,
  viewCount: number = 0,
) => {
  try {
    const params = new URLSearchParams({
      device_platform: "webapp",
      aid: "6383",
      channel: "channel_pc_web",
      filterGids: "",
      tag_id: "",
      share_aweme_id: "",
      live_insert_type: "",
      count: "10",
      refresh_index: String(refreshIndex),
      video_type_select: "1",
      aweme_pc_rec_raw_data: JSON.stringify({
        is_client: false,
        ff_danmaku_status: 1,
        danmaku_switch_status: 1,
        is_dash_user: 1,
        is_auto_play: 0,
        is_full_screen: 0,
        is_full_webscreen: 0,
        is_mute: 0,
        is_speed: 1,
        is_visible: 1,
        related_recommend: 1,
        is_xigua_user: 0,
      }),
      globalwid: "",
      pull_type: "2",
      min_window: "0",
      free_right: "0",
      view_count: String(viewCount),
      plug_block: "0",
      ug_source: "",
      creative_id: "",
      pc_client_type: "1",
      pc_libra_divert: "Windows",
      support_h265: "1",
      support_dash: "1",
      webcast_sdk_version: "170400",
      webcast_version_code: "170400",
      version_code: "170400",
      version_name: "17.4.0",
      cookie_enabled: "true",
      screen_width: "1920",
      screen_height: "1080",
      browser_language: "zh-CN",
      browser_platform: "Win32",
      browser_name: "Chrome",
      browser_version: "150.0.0.0",
      browser_online: "true",
      engine_name: "Blink",
      engine_version: "150.0.0.0",
      os_name: "Windows",
      os_version: "10",
      platform: "PC",
      timestamp: String(Math.floor(Date.now() / 1000)),
    });
    const apiPath = `https://www.douyin.com/aweme/v1/web/tab/feed/?${params.toString()}`;
    const response = await signedGet(apiPath, {
      Referer: "https://www.douyin.com/?recommend=1",
    });
    const payload = response.data;
    return {
      ...payload,
      aweme_list: Array.isArray(payload?.aweme_list)
        ? payload.aweme_list.filter(isPlayableDouyinFeedItem)
        : [],
    };
  } catch (error: any) {
    showError(`获取抖音推荐流失败: ${error.message}`);
    return {
      status_code: -1,
      aweme_list: [],
    };
  }
};

/**
 * 获取用户喜欢的视频列表
 * 接口: https://www.douyin.com/aweme/v1/web/aweme/favorite/
 */
export const getDouyinFavorites = async (maxCursor: number = 0) => {
  try {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
    const apiPath = `https://www.douyin.com/aweme/v1/web/aweme/favorite/?device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1&max_cursor=${maxCursor}&count=10&cookie_enabled=true&browser_language=zh-CN&browser_platform=Win32`;
    
    const signedUrl = signDouyinUrl(apiPath, ua);
    const headers = await getDouyinHeaders({
      "User-Agent": ua,
    });

    const response = await axios.get(signedUrl, { headers });
    return response.data;
  } catch (error: any) {
    showError(`获取抖音喜欢视频失败: ${error.message}`);
    return {
      status_code: -1,
      aweme_list: [],
      max_cursor: maxCursor,
      has_more: 0,
    };
  }
};

/**
 * 获取指定作者作品列表
 * 接口: https://www.douyin.com/aweme/v1/web/aweme/post/
 */
export const getDouyinUserPosts = async (
  secUserId: string,
  maxCursor: number = 0,
) => {
  try {
    const cookie = await getOrSetDouyinCookie();
    const baseParams = new URLSearchParams({
      device_platform: "webapp",
      aid: "6383",
      channel: "channel_pc_web",
      sec_user_id: secUserId,
      max_cursor: String(maxCursor),
      count: "18",
      publish_video_strategy_type: "2",
      pc_client_type: "1",
      version_code: "190600",
      version_name: "19.6.0",
      cookie_enabled: "true",
      browser_language: "zh-CN",
      browser_platform: "Win32",
      browser_name: "Chrome",
      browser_version: "150.0.0.0",
      browser_online: "true",
      engine_name: "Blink",
      engine_version: "109.0",
      os_name: "Windows",
      os_version: "10",
      platform: "PC",
      webid: generateDouyinWebId(),
      msToken: getDouyinMsToken(cookie),
    });
    const extraHeaders = {
      Referer: `https://www.douyin.com/user/${secUserId}`,
      "x-tt-argus": "1",
    };
    const buildUrl = (useAbogus: boolean) => {
      const params = new URLSearchParams(baseParams.toString());
      if (useAbogus) {
        params.set(
          "a_bogus",
          abogus(params.toString(), "", {
            env: { userAgent: DOUYIN_UA, platform: "Win32" },
          }),
        );
      }
      return `https://www.douyin.com/aweme/v1/web/aweme/post/?${params.toString()}`;
    };
    const isValid = (body: any) =>
      body?.status_code === 0 && Array.isArray(body.aweme_list);

    let body: any = null;
    try {
      body = (await signedGet(buildUrl(true), extraHeaders, true)).data || {};
    } catch (error: any) {
      if (error?.response?.status !== 403) throw error;
    }
    if (!isValid(body) || body.aweme_list.length === 0) {
      try {
        const fallback = (await signedGet(buildUrl(false), extraHeaders)).data || {};
        if (isValid(fallback) && fallback.aweme_list.length) body = fallback;
        else if (!body) body = fallback;
      } catch (error: any) {
        if (!body) throw error;
      }
    }
    return body;
  } catch (error: any) {
    showError(`获取抖音作者作品失败: ${error.message}`);
    return {
      status_code: -1,
      aweme_list: [],
      max_cursor: maxCursor,
      has_more: 0,
    };
  }
};

/**
 * 获取视频评论列表
 * 接口: https://www.douyin.com/aweme/v1/web/comment/list/
 */
export const getDouyinComments = async (awemeId: string, cursor: number = 0) => {
  try {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
    const params = new URLSearchParams({
      device_platform: "webapp",
      aid: "6383",
      channel: "channel_pc_web",
      aweme_id: awemeId,
      pc_img_format: "webp",
      cursor: String(cursor),
      count: "10",
      item_type: "0",
      insert_ids: "",
      whale_cut_token: "",
      cut_version: "1",
      rcFT: "",
      update_version_code: "170400",
      pc_client_type: "1",
      pc_libra_divert: "Windows",
      support_h265: "1",
      support_dash: "1",
      cpu_core_num: "22",
      version_code: "170400",
      version_name: "17.4.0",
      cookie_enabled: "true",
      screen_width: "1646",
      screen_height: "1098",
      browser_language: "zh-CN",
      browser_platform: "Win32",
      browser_name: "Chrome",
      browser_version: "129.0.0.0",
      browser_online: "true",
      engine_name: "Blink",
      engine_version: "129.0.0.0",
      os_name: "Windows",
      os_version: "10",
      device_memory: "32",
      platform: "PC",
      downlink: "5.75",
      effective_type: "4g",
      round_trip_time: "50",
    });
    const apiPath = `https://www-hj.douyin.com/aweme/v1/web/comment/list/?${params.toString()}`;
    
    const signedUrl = signDouyinUrl(apiPath, ua);
    const headers = await getDouyinHeaders({
      "User-Agent": ua,
      "Referer": `https://www.douyin.com/video/${awemeId}`,
    });

    console.log(`[getDouyinComments] 开始请求评论: awemeId=${awemeId}, cursor=${cursor}`);
    const response = await axios.get(signedUrl, { headers });
    console.log(`[getDouyinComments] 请求完成: status_code=${response.data.status_code}, comments count=${response.data.comments?.length || 0}, has_more=${response.data.has_more}, cursor=${response.data.cursor}`);
    
    return response.data;
  } catch (error: any) {
    console.error(`[getDouyinComments] 请求失败: ${error.message}`);
    showError(`获取抖音评论失败: ${error.message}`);
    return {
      status_code: -1,
      comments: [],
      total: 0,
      cursor: cursor,
      has_more: 0,
    };
  }
};

/**
 * 抖音视频点赞与取消点赞 (喜欢/取消喜欢)
 * 接口: https://www.douyin.com/aweme/v1/web/commit/item/digg/
 */
export const diggDouyinVideo = async (awemeId: string, type: number) => {
  try {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
    const apiPath = `https://www.douyin.com/aweme/v1/web/commit/item/digg/?device_platform=webapp&aid=6383&channel=channel_pc_web&cookie_enabled=true&browser_language=zh-CN&browser_platform=Win32`;
    
    // 构建 POST Body 并序列化
    const postDataStr = `aweme_id=${awemeId}&type=${type}`;
    
    // 对 URL 和 Body 组合签名以过 xbogus 校验
    const signedUrl = signDouyinUrl(apiPath + "&" + postDataStr, ua);
    
    // 从 Cookie 提取 passport_csrf_token，防止 403 跨站伪造拦截
    const cookie = (await getOrSetDouyinCookie()) as string;
    const csrfMatch = cookie.match(/passport_csrf_token=([^;]+)/);
    const csrfToken = csrfMatch ? csrfMatch[1] : "";
    
    const headers = await getDouyinHeaders({
      "User-Agent": ua,
      "Referer": `https://www.douyin.com/video/${awemeId}`,
      "Origin": "https://www.douyin.com",
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Secsdk-Csrf-Token": csrfToken
    });

    console.log(`[diggDouyinVideo] 请求点赞接口: awemeId=${awemeId}, type=${type}, csrfToken=${csrfToken ? "存在" : "缺失"}`);
    const response = await axios.post(signedUrl, postDataStr, { headers });
    console.log(`[diggDouyinVideo] 点赞接口返回: status_code=${response.data.status_code}, status_msg=${response.data.status_msg}`);
    
    return response.data;
  } catch (error: any) {
    console.error(`[diggDouyinVideo] 点赞接口异常: ${error.message}`);
    showError(`抖音视频喜欢操作失败: ${error.message}`);
    return {
      status_code: -1,
      status_msg: error.message
    };
  }
};

/**
 * 获取博主关注视频流
 * 接口: https://www.douyin.com/aweme/v1/web/follow/feed/
 */
export const getDouyinFollowing = async (maxCursor: number = 0) => {
  try {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
    const apiPath = `https://www.douyin.com/aweme/v1/web/follow/feed/?device_platform=webapp&aid=6383&channel=channel_pc_web&count=10&min_cursor=0&max_cursor=${maxCursor}&cookie_enabled=true&browser_language=zh-CN&browser_platform=Win32`;
    
    const signedUrl = signDouyinUrl(apiPath, ua);
    const headers = await getDouyinHeaders({
      "User-Agent": ua,
      "Referer": "https://www.douyin.com/follow",
    });

    const response = await axios.get(signedUrl, { headers });
    
    // 关注视频流接口返回的数据格式是包在 data[].aweme 中，在此进行扁平化提取
    const rawData = response.data.data || [];
    const awemeList = rawData.map((item: any) => item.aweme).filter(Boolean);

    return {
      status_code: response.data.status_code,
      aweme_list: awemeList,
      max_cursor: response.data.cursor || maxCursor,
      has_more: response.data.has_more === 1 || response.data.has_more === true,
    };
  } catch (error: any) {
    showError(`获取关注视频流失败: ${error.message}`);
    return {
      status_code: -1,
      aweme_list: [],
      max_cursor: maxCursor,
      has_more: false,
    };
  }
};

export const getDouyinDanmaku = async (
  awemeId: string,
  duration: number,
  start: number,
) => {
  const end = Math.max(start, Math.min(start + 32_000, duration));
  const params = new URLSearchParams({
    device_platform: "webapp",
    aid: "6383",
    channel: "channel_pc_web",
    app_name: "aweme",
    format: "json",
    group_id: awemeId,
    item_id: awemeId,
    start_time: String(start),
    end_time: String(end),
    duration: String(duration),
    update_version_code: "170400",
    pc_client_type: "1",
    cookie_enabled: "true",
    browser_language: "zh-CN",
    browser_platform: "Win32",
  });
  const headers = await getDouyinHeaders({
    "User-Agent": DOUYIN_UA,
    Referer: "https://www.douyin.com/",
    Accept: "application/json, text/plain, */*",
    "Accept-Encoding": "identity",
  });
  const response = await axios.get(
    `https://www-hj.douyin.com/aweme/v1/web/danmaku/get_v2/?${params.toString()}`,
    { headers, timeout: 15_000 },
  );
  return response.data;
};

export const resolveDouyinPlayUrl = async (playUrl: string) => {
  const parsed = new URL(playUrl);
  const isDouyinHost = parsed.hostname === "douyin.com" || parsed.hostname.endsWith(".douyin.com");
  if (!isDouyinHost || !parsed.pathname.includes("/aweme/v1/play/")) {
    throw new Error("不允许解析非抖音播放入口");
  }
  return { url: playUrl };
};

export const getDouyinLiveFeed = async (maxTime: number = 0) => {
  const params = new URLSearchParams({
    aid: "6383",
    app_name: "douyin_web",
    live_id: "1",
    device_platform: "web",
    language: "zh-CN",
    enter_from: "page_refresh",
    cookie_enabled: "true",
    screen_width: "1920",
    screen_height: "1080",
    browser_language: "zh-CN",
    browser_platform: "Win32",
    browser_name: "Chrome",
    browser_version: "151.0.0.0",
    os_name: "Windows",
    os_version: "10",
    channel: "channel_pc_web",
    request_tag_from: "web",
    need_map: "1",
    liveid: "1",
    is_draw: "1",
    inner_from_drawer: "0",
    custom_count: "50",
    action: "load_more",
    action_type: "loadmore",
    enter_source: "web_homepage_hot_web_live_card",
    source_key: "web_homepage_hot_web_live_card",
    is_ssr: "true",
  });
  if (maxTime > 0) params.set("max_time", String(maxTime));

  const response = await signedGet(
    `https://live-hj.douyin.com/webcast/feed/?${params.toString()}`,
    {
      Referer: "https://live.douyin.com/",
      Origin: "https://live.douyin.com",
    },
  );
  const payload = response.data;
  const rooms = (payload.data || [])
    .filter((entry: any) => (entry.type == null || entry.type === 1) && entry.data)
    .map((entry: any) => entry.data)
    .filter((room: any) => room?.owner?.web_rid)
    .map(liveRoomToAweme);
  return {
    status_code: payload.status_code,
    status_msg: payload.status_msg,
    aweme_list: rooms,
    max_time: payload.extra?.max_time || maxTime,
    has_more: payload.extra?.has_more ?? true,
  };
};

export const getDouyinFollowedLiveRooms = async () => {
  const params = new URLSearchParams({
    aid: "6383",
    app_name: "douyin_web",
    live_id: "1",
    device_platform: "web",
    language: "zh-CN",
    enter_from: "page_refresh",
    cookie_enabled: "true",
    screen_width: "1920",
    screen_height: "1080",
    browser_language: "zh-CN",
    browser_platform: "Win32",
    browser_name: "Chrome",
    browser_version: "151.0.0.0",
    os_name: "Windows",
    os_version: "10",
    enter_source: "homepage_pc_followtop",
    need_pinned_info: "0",
    follow_session_id: "0",
    source_key: "web_homepage_follow_top",
    webcast_version_code: "170400",
    version_code: "170400",
    need_map: "1",
  });
  const response = await signedGet(
    `https://live.douyin.com/webcast/feed/follow_top/?${params.toString()}`,
    {
      Referer: "https://live.douyin.com/",
      Origin: "https://live.douyin.com",
    },
  );
  const payload = response.data;
  const rooms = (payload.data || [])
    .filter((entry: any) => entry.type === 2 && entry.data)
    .map((entry: any) => entry.data)
    .filter((room: any) => room?.owner?.web_rid)
    .map(liveRoomToAweme);
  return {
    status_code: payload.status_code,
    status_msg: payload.status_msg,
    aweme_list: rooms,
    has_more: false,
  };
};

export const getDouyinPlayableLiveRoom = async (
  webRid: string,
  roomId: string = "",
) => {
  const fetchRoom = async (useRoomId: boolean) => {
    const params = new URLSearchParams({
      aid: "6383",
      app_name: "douyin_web",
      live_id: "1",
      device_platform: "web",
      language: "zh-CN",
      browser_language: "zh-CN",
      browser_platform: "Win32",
      browser_name: "Chrome",
      browser_version: "151.0.0.0",
      msToken: "",
    });
    if (useRoomId) {
      if (roomId) params.set("room_id", roomId);
      if (webRid) params.set("web_rid", webRid);
    } else if (webRid) {
      params.set("web_rid", webRid);
    }
    const target = useRoomId ? roomId || webRid : webRid;
    const response = await signedGet(
      `https://live.douyin.com/webcast/room/web/enter/?${params.toString()}`,
      {
        Referer: `https://live.douyin.com/${target}`,
        Origin: "https://live.douyin.com",
      },
    );
    return response.data || {};
  };

  let payload = await fetchRoom(false);
  if (
    (payload.status_code !== 0 || !payload.data?.data?.[0]) &&
    roomId &&
    roomId !== webRid
  ) {
    try {
      payload = await fetchRoom(true);
    } catch {
      // 保留第一次请求的错误信息
    }
  }

  const rawRoom = payload.data?.data?.[0];
  const resolvedWebRid = rawRoom?.web_rid || webRid;
  const room = rawRoom
    ? {
        ...rawRoom,
        web_rid: resolvedWebRid,
        owner: {
          ...rawRoom.owner,
          web_rid: rawRoom.owner?.web_rid || resolvedWebRid,
        },
      }
    : null;
  const hlsMap = room?.stream_url?.hls_pull_url_map || {};
  const hasPlayableHls = Boolean(
    hasSdkH264Hls(room?.stream_url) ||
      room?.stream_url?.hls_pull_url ||
      Object.values(hlsMap).some(Boolean),
  );
  if (payload.status_code !== 0 || room?.status !== 2 || !hasPlayableHls) {
    throw new Error(payload.status_msg || "直播间已结束或暂无可播放线路");
  }
  return {
    status_code: payload.status_code,
    status_msg: payload.status_msg,
    room,
    aweme: room ? liveRoomToAweme(room) : null,
  };
};

export const getDouyinUserProfile = async (secUserId: string) => {
  const params = new URLSearchParams({
    device_platform: "webapp",
    aid: "6383",
    channel: "channel_pc_web",
    sec_user_id: secUserId,
    publish_video_strategy_type: "2",
    personal_center_strategy: "1",
    pc_client_type: "1",
    version_code: "170400",
    version_name: "17.4.0",
    cookie_enabled: "true",
    browser_language: "zh-CN",
    browser_platform: "Win32",
    browser_name: "Chrome",
    browser_version: "151.0.0.0",
    browser_online: "true",
    engine_name: "Blink",
    engine_version: "151.0.0.0",
    os_name: "Windows",
    os_version: "10",
    platform: "PC",
  });
  const response = await signedGet(
    `https://www.douyin.com/aweme/v1/web/user/profile/other/?${params.toString()}`,
    { Referer: `https://www.douyin.com/user/${secUserId}` },
  );
  return response.data;
};

/**
 * 搜索抖音视频
 * 接口: https://www.douyin.com/aweme/v1/web/general/search/single/
 */
export const searchDouyinVideo = async (
  keyword: string,
  offset: number = 0,
  count: number = 15,
  searchId: string = "",
) => {
  try {
    const cookie = await getOrSetDouyinCookie();
    const params = new URLSearchParams({
      device_platform: "webapp",
      aid: "6383",
      channel: "channel_pc_web",
      search_channel: "aweme_general",
      enable_history: "1",
      keyword,
      search_source: "tab_search",
      query_correct_type: "1",
      is_filter_search: "0",
      from_group_id: "7378810571505847586",
      offset: String(offset),
      count: String(count),
      need_filter_settings: "1",
      list_type: "multi",
      search_id: searchId,
      update_version_code: "170400",
      pc_client_type: "1",
      version_code: "190600",
      version_name: "19.6.0",
      cookie_enabled: "true",
      screen_width: "1920",
      screen_height: "1080",
      browser_language: "zh-CN",
      browser_platform: "Win32",
      browser_name: "Chrome",
      browser_version: "150.0.0.0",
      browser_online: "true",
      engine_name: "Blink",
      engine_version: "109.0",
      os_name: "Windows",
      os_version: "10",
      platform: "PC",
      effective_type: "4g",
      round_trip_time: "50",
      webid: generateDouyinWebId(),
      msToken: getDouyinMsToken(cookie),
    });

    params.set(
      "a_bogus",
      abogus(params.toString(), "", {
        env: { userAgent: DOUYIN_UA, platform: "Win32" },
      }),
    );

    const apiPath = `https://www.douyin.com/aweme/v1/web/general/search/single/?${params.toString()}`;
    const response = await signedGet(
      apiPath,
      {
        Referer: `https://www.douyin.com/search/${encodeURIComponent(keyword)}?aid=f594bbd9-a0e2-4651-9319-ebe3cb6298c1&type=general`,
        "x-tt-argus": "1",
      },
      true,
    );
    let body = response.data || {};
    const resultCount = (res: any) =>
      (Array.isArray(res?.data) ? res.data.length : 0) +
      (Array.isArray(res?.aweme_list) ? res.aweme_list.length : 0);

    // 空结果先用备用签名重试，仍为空则回退到真实浏览器抓取（verify_check 风控）
    if (body.status_code === 0 && resultCount(body) === 0) {
      const fallbackParams = new URLSearchParams(params.toString());
      fallbackParams.delete("a_bogus");
      const fallbackPath = `https://www.douyin.com/aweme/v1/web/general/search/single/?${fallbackParams.toString()}`;
      try {
        const fallbackResponse = await signedGet(fallbackPath, {
          Referer: `https://www.douyin.com/search/${encodeURIComponent(keyword)}?aid=f594bbd9-a0e2-4651-9319-ebe3cb6298c1&type=general`,
          "x-tt-argus": "1",
        });
        body = fallbackResponse.data || body;
      } catch {
        // 备用签名请求失败时继续走浏览器兜底
      }
    }
    if (body.status_code === 0 && resultCount(body) === 0) {
      try {
        body = await browserSearch.get(offset, keyword, cookie ?? "");
      } catch (error: any) {
        console.error("[douyin search] 浏览器兜底失败:", error?.message || error);
        showError(`抖音搜索兜底失败: ${error?.message || "未知错误"}`);
      }
    }

    if (body.status_code !== 0) {
      const needLogin = body.status_code === 2483;
      return {
        status_code: body.status_code ?? -1,
        status_msg: needLogin
          ? "搜索需要登录抖音，请先点击右上角登录"
          : body.status_msg || "搜索失败，请检查 Cookie 是否有效",
        need_login: needLogin,
        aweme_list: [],
        cursor: offset,
        has_more: 0,
      };
    }

    // 综合搜索结果里混有用户/直播/图集等条目，只保留可播放的视频或可换流的直播
    const sourceList = Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.aweme_list)
        ? body.aweme_list
        : [];
    const awemeList = sourceList
      .map((item: any, index: number) => {
        const aweme = item?.aweme_info || item;
        if (isDouyinLiveSearchItem(aweme)) {
          const room = parseDouyinLiveRoom(aweme) || {};
          const webRid = getDouyinLiveWebRid(aweme);
          const roomId = room?.id_str || room?.id || room?.room_id || "";
          return {
            ...aweme,
            aweme_id:
              aweme?.aweme_id ||
              `live-${webRid || roomId || offset + index}`,
            aweme_type: 101,
            liveRoom: room,
            webRid,
            roomId: roomId ? String(roomId) : "",
          };
        }
        return {
          ...aweme,
          aweme_id: aweme?.aweme_id || `search-${offset}-${index}`,
        };
      })
      .filter(
        (item: any) =>
          Boolean(item?.liveRoom) ||
          Boolean(parseDouyinLiveRoom(item)) ||
          hasDouyinVideoPlaySource(item),
      );

    const rawCount = resultCount(body);
    return {
      status_code: 0,
      status_msg:
        awemeList.length === 0
          ? rawCount === 0
            ? "接口未返回数据，可能是签名失效或 Cookie 过期，请更新 Cookie 后重试"
            : `接口返回 ${rawCount} 条数据，未解析出视频或直播`
          : undefined,
      aweme_list: awemeList,
      cursor: body.cursor ?? offset + count,
      has_more: body.has_more ? 1 : 0,
      search_id: body.search_id || searchId,
    };
  } catch (error: any) {
    showError(`搜索抖音视频失败: ${error.message}`);
    return {
      status_code: -1,
      status_msg: error.message,
      aweme_list: [],
      cursor: offset,
      has_more: 0,
    };
  }
};

