/*
 * 金牌影院 (m.ksnnhbj.com) 数据接口。
 * 站点的网页数据来自 /api/mw-movie，请求需要按站点算法生成签名。
 */
import axios from "axios";
import { createHash, randomUUID } from "crypto";

const SITE_ORIGIN = "https://m.ksnnhbj.com";
const API_PREFIX = `${SITE_ORIGIN}/api/mw-movie`;
const SIGN_KEY = "cb808529bae6b6be45ecfab29a4889bc";

/** 手机号短信登录后拿到的 token，由 Provider 在启动/登录时注入 */
let authToken = "";

export function setKsnAuthToken(token: string): void {
  authToken = String(token || "").trim();
}

export function getKsnAuthToken(): string {
  return authToken;
}

export interface KsnCategory {
  id: number;
  name: string;
}

export interface KsnVideo {
  id: number;
  name: string;
  pic: string;
  remarks: string;
  score: number;
  year: string;
}

export interface KsnEpisode {
  nid: number;
  name: string;
}

export interface KsnVideoDetail {
  id: number;
  name: string;
  pic: string;
  remarks: string;
  episodes: KsnEpisode[];
}

export interface KsnPlaySource {
  url: string;
  resolution: number;
  resolutionName: string;
  /** 站点标记该清晰度需要登录；播放地址本身带鉴权，可直接使用 */
  needLogin: boolean;
}

export const KSN_CATEGORIES: KsnCategory[] = [
  { id: 2, name: "电视剧" },
  { id: 1, name: "电影" },
  { id: 3, name: "综艺" },
  { id: 4, name: "动漫" },
  { id: 88, name: "短剧" },
];

function buildSignHeaders(params: Record<string, string | number>) {
  const t = Date.now().toString();
  const query = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const raw = query
    ? `${query}&key=${SIGN_KEY}&t=${t}`
    : `key=${SIGN_KEY}&t=${t}`;
  const md5 = createHash("md5").update(raw).digest("hex");
  const sign = createHash("sha1").update(md5).digest("hex");
  return {
    sign,
    t,
    deviceId: randomUUID(),
    "client-type": "3",
    ...(authToken ? { authorization: authToken } : {}),
  };
}

interface KsnResponse<T> {
  code: number;
  msg: string;
  data: T;
}

async function apiGet<T>(
  path: string,
  params: Record<string, string | number>,
): Promise<T> {
  let response;
  try {
    response = await axios.get<KsnResponse<T>>(`${API_PREFIX}${path}`, {
      params,
      headers: buildSignHeaders(params),
      timeout: 15000,
      responseType: "json",
    });
  } catch (error) {
    throw new Error(`请求影视站失败: ${(error as Error).message}`);
  }
  const body = response.data;
  if (!body || body.code !== 200) {
    throw new Error(body?.msg || `影视站返回异常 (${body?.code})`);
  }
  return body.data;
}

interface VideoListData {
  totalCount: number;
  pageNum: number;
  totalPage: number;
  list: Array<{
    vodId: number;
    vodName: string;
    vodPic: string;
    vodRemarks: string;
    vodScore: number;
    vodYear: string;
  }>;
}

export async function getKsnVideoList(
  categoryId: number,
  page = 1,
  pageSize = 30,
): Promise<{ list: KsnVideo[]; totalPage: number }> {
  const data = await apiGet<VideoListData>("/anonymous/video/list", {
    pageNum: page,
    pageSize,
    type1: categoryId,
  });
  return {
    list: (data.list || []).map((item) => ({
      id: item.vodId,
      name: item.vodName,
      pic: item.vodPic,
      remarks: item.vodRemarks,
      score: item.vodScore,
      year: item.vodYear,
    })),
    totalPage: data.totalPage || 1,
  };
}

interface VideoDetailData {
  vodId: number;
  vodName: string;
  vodPic: string;
  vodRemarks: string;
  episodeList: Array<{ nid: number; name: string }>;
}

interface SearchData {
  result: {
    totalPage: number;
    list: Array<{
      vodId: number;
      vodName: string;
      vodPic: string;
      vodRemarks: string;
      vodScore: number;
      vodYear: string;
    }>;
  };
}

export async function searchKsnVideos(
  keyword: string,
  page = 1,
  pageSize = 30,
): Promise<{ list: KsnVideo[]; totalPage: number }> {
  const data = await apiGet<SearchData>("/anonymous/video/searchByWord", {
    keyword,
    pageNum: page,
    pageSize,
  });
  const result = data.result || { list: [], totalPage: 1 };
  return {
    list: result.list.map((item) => ({
      id: item.vodId,
      name: item.vodName,
      pic: item.vodPic,
      remarks: item.vodRemarks,
      score: item.vodScore,
      year: item.vodYear,
    })),
    totalPage: result.totalPage || 1,
  };
}

export async function getKsnVideoDetail(
  vodId: number,
): Promise<KsnVideoDetail> {
  const data = await apiGet<VideoDetailData>("/anonymous/video/detail", {
    id: vodId,
  });
  return {
    id: data.vodId,
    name: data.vodName,
    pic: data.vodPic,
    remarks: data.vodRemarks,
    episodes: (data.episodeList || []).map((episode) => ({
      nid: episode.nid,
      name: episode.name,
    })),
  };
}

interface EpisodeUrlData {
  list: Array<{
    url: string;
    flag: boolean;
    needLogin: boolean;
    resolution: number;
    resolutionName: string;
  }>;
}

export async function getKsnPlaySources(
  vodId: number,
  nid: number,
): Promise<KsnPlaySource[]> {
  const data = await apiGet<EpisodeUrlData>(
    "/anonymous/v2/video/episode/url",
    { id: vodId, nid },
  );
  const sources = (data.list || [])
    .filter((item) => !!item.url)
    .map((item) => ({
      url: item.url,
      resolution: item.resolution,
      resolutionName: item.resolutionName,
      needLogin: !!item.needLogin,
    }));
  sources.sort((a, b) => {
    if (!authToken) {
      // 未登录时高清晰度标记 needLogin，优先给可直接播放的 480P
      const aFree = a.resolution <= 480 ? 1 : 0;
      const bFree = b.resolution <= 480 ? 1 : 0;
      return bFree - aFree || b.resolution - a.resolution;
    }
    // 已登录（手机号验证码）后从高到低排列，用户可直接选 1080P/720P
    return b.resolution - a.resolution;
  });
  return sources;
}
