/*
 * @Description: Bilibili API requests
 */

import type {
  BilibiliRecommendResponse,
  BilibiliPopularResponse,
  BilibiliFollowedLiveResponse,
  BilibiliLiveResponse,
  BilibiliLiveIndexResponse,
  BilibiliDynamicResponse,
  BilibiliWatchLaterResponse,
  BilibiliFavoriteFoldersResponse,
  BilibiliFavoriteDetailResponse,
  BilibiliPlayUrlResponse,
  BilibiliBangumiRecommendResponse,
  BilibiliBangumiSeasonResponse,
  BilibiliWatchLaterDelResponse,
  BilibiliDanmakuResponse,
  BilibiliSearchResponse,
  BilibiliUserVideosResponse,
  BilibiliUserCardResponse,
} from "../types/bilibili";
import type { CommandList } from "../../../types/commands";

type RequestFunc = <T = any>(
  command: CommandList,
  payload: any,
  content?: string
) => Promise<T>;

export class BilibiliApi {
  private request: RequestFunc;

  constructor(request: RequestFunc) {
    this.request = request;
  }

  // 获取推荐视频列表
  getRecommend() {
    return this.request<BilibiliRecommendResponse>(
      "BILIBILI_RECOMMEND",
      null,
      "请求推荐视频中..."
    );
  }

  // 获取热门视频列表
  getPopular(page: number = 1) {
    return this.request<BilibiliPopularResponse>(
      "BILIBILI_POPULAR",
      { page },
      "请求热门视频中..."
    );
  }

  // 获取直播列表
  getFollowedLive(page: number = 1, pageSize: number = 50) {
    return this.request<BilibiliFollowedLiveResponse>(
      "BILIBILI_FOLLOWED_LIVE",
      { page, pageSize },
      "请求关注直播中..."
    );
  }

  getLive(page: number = 1) {
    return this.request<BilibiliLiveResponse>(
      "BILIBILI_LIVE",
      { page },
      "请求直播中..."
    );
  }

  // 获取直播首页模块（新接口聚合数据）
  getLiveIndex() {
    return this.request<BilibiliLiveIndexResponse>(
      "BILIBILI_LIVE_INDEX",
      null,
      "请求直播首页中..."
    );
  }

  // 获取直播流地址
  getLivePlayUrl(roomId: number, qn: number = 10000) {
    return this.request<BilibiliPlayUrlResponse>(
      "BILIBILI_LIVE_PLAYURL",
      { roomId, qn },
      "获取直播流中..."
    );
  }

  // 获取动态列表
  getDynamic(page: number = 1, offset?: string) {
    return this.request<BilibiliDynamicResponse>(
      "BILIBILI_DYNAMIC",
      { page, offset },
      "请求动态中..."
    );
  }

  // 获取待看列表
  getWatchLater(page: number = 1, pageSize: number = 20) {
    return this.request<BilibiliWatchLaterResponse>(
      "BILIBILI_WATCHLATER",
      { page, pageSize },
      "请求待看列表中..."
    );
  }

  // 获取收藏夹列表
  getFavoriteFolders() {
    return this.request<BilibiliFavoriteFoldersResponse>(
      "BILIBILI_FAVORITE_FOLDERS",
      null,
      "请求收藏夹列表中..."
    );
  }

  // 获取收藏夹详情（视频列表）
  getFavoriteDetail(mediaId: number, page: number = 1, pageSize: number = 20) {
    return this.request<BilibiliFavoriteDetailResponse>(
      "BILIBILI_FAVORITE_DETAIL",
      { mediaId, page, pageSize },
      "请求收藏夹视频中..."
    );
  }

  // 加入待看
  addToWatchLater(bvid: string) {
    return this.request<{ code: number; message: string }>(
      "BILIBILI_ADD_TO_WATCHLATER",
      { bvid },
      "加入待看中..."
    );
  }

  // 获取视频播放链接
  getPlayUrl(bvid: string, cid: number) {
    return this.request<BilibiliPlayUrlResponse>(
      "BILIBILI_PLAYURL",
      { bvid, cid },
      "获取播放链接中..."
    );
  }

  // 获取番剧推荐列表
  getBangumiRecommend(page: number = 1, pageSize: number = 20, seasonType: number = 1) {
    return this.request<BilibiliBangumiRecommendResponse>(
      "BILIBILI_BANGUMI_RECOMMEND",
      { page, pageSize, seasonType },
      "请求番剧推荐中..."
    );
  }

  // 获取番剧详情与分集列表
  getBangumiSeason(seasonId: number) {
    return this.request<BilibiliBangumiSeasonResponse>(
      "BILIBILI_BANGUMI_SEASON",
      { seasonId },
      "请求番剧详情中..."
    );
  }

  // 获取番剧正片播放链接
  getBangumiPlayUrl(bvid: string, cid: number, epId?: number) {
    return this.request<BilibiliPlayUrlResponse>(
      "BILIBILI_BANGUMI_PLAYURL",
      { bvid, cid, epId },
      "获取番剧播放链接中..."
    );
  }

  // 获取视频详情（包含分P）
  getVideoInfo(bvid: string) {
    return this.request<any>(
      "BILIBILI_VIDEO_INFO",
      { bvid },
      "获取视频详情中..."
    );
  }

  // 上报视频播放心跳与历史记录
  reportHeartbeat(payload: {
    aid?: number;
    bvid: string;
    cid: number;
    played_time: number;
    realtime?: number;
    start_ts?: number;
    play_type?: number;
  }) {
    return this.request<any>(
      "BILIBILI_HEARTBEAT",
      payload,
      "" // 心跳过程对用户无感，不用传递 loading 提示
    );
  }

  // 移除稍后再看
  delWatchLater(avid: string) {
    return this.request<BilibiliWatchLaterDelResponse>(
      "BILIBILI_WATCHLATER_DEL",
      { avid },
      "移除待看中..."
    );
  }

  // 获取弹幕
  getDanmaku(cid: number) {
    return this.request<BilibiliDanmakuResponse>(
      "BILIBILI_GET_DANMAKU",
      { cid },
      "获取弹幕中..."
    );
  }

  // 搜索视频
  search(keyword: string, page: number = 1) {
    return this.request<BilibiliSearchResponse>(
      "BILIBILI_SEARCH",
      { keyword, page },
      "搜索中..."
    );
  }

  // 搜索影视（真人剧/电影）
  searchMediaFt(keyword: string, page: number = 1) {
    return this.request<any>("BILIBILI_SEARCH_MEDIA_FT", { keyword, page });
  }

  // 获取用户上传的视频列表
  getUserVideos(mid: number, page: number = 1) {
    return this.request<BilibiliUserVideosResponse>(
      "BILIBILI_USER_VIDEOS",
      { mid, page },
      "获取用户视频中..."
    );
  }

  // 获取用户卡片信息
  getUserCard(mid: number) {
    return this.request<BilibiliUserCardResponse>(
      "BILIBILI_USER_CARD",
      { mid },
      "获取用户信息中..."
    );
  }

  // 关注/取消关注用户
  modifyRelation(fid: number, act: 1 | 2) {
    return this.request<{ code: number; message: string }>(
      "BILIBILI_MODIFY_RELATION",
      { fid, act },
      act === 1 ? "关注中..." : "取消关注中..."
    );
  }
}
