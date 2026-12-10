/*
 * @Description: B站视频卡片组件
 */
import React, { useState, useRef } from "react";
import {
  PlayCircleOutlined,
  PlayCircleFilled,
  MessageOutlined,
  ClockCircleOutlined,
  PlusCircleOutlined,
  LoadingOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  UnorderedListOutlined,
  PlaySquareOutlined,
} from "@ant-design/icons";
import { App } from "antd";
import type {
  BilibiliListItem,
  BilibiliPlayUrlResponse,
  BilibiliDanmakuResponse,
  BilibiliVideoPage,
  BilibiliUgcSeason,
} from "../types/bilibili";
import { flattenSeasonEpisodes } from "../utils/season";
import { usePlayerStore } from "../store/player";
import dayjs from "dayjs";
import ArtPlayerComponent from "./ArtPlayerComponent";
import { useRequest } from "../hooks/useRequest";
import { BilibiliApi } from "../api";
import { useBilibiliHeartbeat } from "../hooks/useBilibiliHeartbeat";
import Artplayer from "artplayer";

export interface VideoCardProps {
  item: BilibiliListItem;
  onCopyLink?: (url: string) => void;
  onAddToWatchLater?: (bvid: string) => void;
  onDeleteFromWatchLater?: (avid: string) => void;
  onGetPlayUrl?: (
    bvid: string,
    cid: number,
  ) => Promise<BilibiliPlayUrlResponse>;
  onGetLivePlayUrl?: (roomId: number) => Promise<BilibiliPlayUrlResponse>;
  onGetDanmaku?: (cid: number) => Promise<BilibiliDanmakuResponse>;
  onError?: (message: string) => void;
  onUserClick?: (owner: BilibiliListItem["owner"]) => void;
  // 自定义点击播放行为（例如搜索结果：加入播放列表并关闭搜索页）
  onPlayClick?: (video: BilibiliListItem) => void;
}

// 格式化播放量
const formatCount = (count: number | undefined | null): string => {
  if (!count) return "0";
  if (count >= 10000) {
    return (count / 10000).toFixed(1) + "万";
  }
  return count.toString();
};

// 格式化时长
const formatDuration = (seconds: number): string => {
  if (seconds === 0) return "LIVE";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}`;
  }
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
};

// 合集信息缓存，避免重复请求
const seasonCache = new Map<string, BilibiliUgcSeason | null>();
const seasonRequests = new Map<string, Promise<BilibiliUgcSeason | null>>();

const VideoCard: React.FC<VideoCardProps> = ({
  item,
  onAddToWatchLater,
  onDeleteFromWatchLater,
  onGetPlayUrl,
  onGetLivePlayUrl,
  onGetDanmaku,
  onUserClick,
  onPlayClick,
}) => {
  const { message } = App.useApp();
  const { addToPlaylist, replacePlaylistAndPlay, setCurrentVideo } =
    usePlayerStore();
  const { request } = useRequest();
  const apiClient = React.useMemo(() => new BilibiliApi(request), [request]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [audioCid, setAudioCid] = useState<number | undefined>(undefined);
  const [danmakuData, setDanmakuData] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [isPagesExpanded, setIsPagesExpanded] = useState(false);
  const [selectedCid, setSelectedCid] = useState<number>(item.cid || 0);
  const [pages, setPages] = useState<BilibiliVideoPage[]>(item.pages || []);
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [season, setSeason] = useState<BilibiliUgcSeason | null>(null);
  const [isSeasonOpen, setIsSeasonOpen] = useState(false);
  const [isLoadingSeason, setIsLoadingSeason] = useState(false);
  const artRef = useRef<Artplayer | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const detailRequestedRef = useRef(false);

  const totalPagesCount = pages.length > 0 ? pages.length : item.videos || (item.pages ? item.pages.length : 1);
  const isMultiP = !item.is_folder && (totalPagesCount > 1 || (item.pages && item.pages.length > 1));

  React.useEffect(() => {
    if (item.pages && item.pages.length > 0) {
      setPages(item.pages);
    }
  }, [item.pages]);

  const loadPages = async () => {
    if (pages.length > 0 || isLoadingPages) return pages;
    setIsLoadingPages(true);
    try {
      const res = await apiClient.getVideoInfo(item.bvid);
      if (res?.code === 0 && res.data?.pages) {
        const fetchedPages = res.data.pages as BilibiliVideoPage[];
        setPages(fetchedPages);
        return fetchedPages;
      }
    } catch (err) {
      console.error("加载分P列表失败:", err);
    } finally {
      setIsLoadingPages(false);
    }
    return [];
  };

  const seasonEpisodes = React.useMemo(
    () => flattenSeasonEpisodes(season, item),
    [season, item],
  );

  // 通过 bvid 拉取合集信息（带缓存与并发去重）
  const requestSeason = React.useCallback(() => {
    if (seasonCache.has(item.bvid)) {
      return Promise.resolve(seasonCache.get(item.bvid) ?? null);
    }
    const pending = seasonRequests.get(item.bvid);
    if (pending) return pending;

    const task = (async () => {
      try {
        const res = await apiClient.getVideoInfo(item.bvid);
        const info: BilibiliUgcSeason | null =
          res?.code === 0 ? res.data?.ugc_season ?? null : null;
        seasonCache.set(item.bvid, info);
        // 分P 与合集相互独立，只要有分P 就同步，便于直接展示「分P选集」
        if (res?.code === 0 && res.data?.pages?.length) {
          setPages(res.data.pages as BilibiliVideoPage[]);
        }
        return info;
      } catch (err) {
        console.error("加载合集信息失败:", err);
        return null;
      } finally {
        seasonRequests.delete(item.bvid);
      }
    })();

    seasonRequests.set(item.bvid, task);
    return task;
  }, [apiClient, item.bvid]);

  // 鼠标悬停时预取合集信息，便于直接展示入口
  const prefetchSeason = React.useCallback(async () => {
    if (season || isLoadingSeason || item.is_folder || item.duration === 0) return;
    const cached = seasonCache.get(item.bvid);
    if (cached) {
      setSeason(cached);
      return;
    }
    const info = await requestSeason();
    if (info) setSeason(info);
  }, [season, isLoadingSeason, item.bvid, item.is_folder, item.duration, requestSeason]);

  // 搜索结果缺少 cid / 分P / 合集信息：进入视口后自动补一次详情
  React.useEffect(() => {
    if (item.cid || item.is_folder || item.duration === 0) return;
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (detailRequestedRef.current) return;
        detailRequestedRef.current = true;
        void prefetchSeason();
      },
      { rootMargin: "120px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [item.bvid, item.cid, item.duration, item.is_folder, prefetchSeason]);

  // 拉取合集信息，首次点击时需要请求视频详情
  const loadSeason = async () => {
    if (season) return season;
    if (isLoadingSeason) return null;
    setIsLoadingSeason(true);
    try {
      const info = await requestSeason();
      if (info && flattenSeasonEpisodes(info, item).length > 0) {
        setSeason(info);
        return info;
      }
    } catch (err) {
      console.error("加载合集信息失败:", err);
    } finally {
      setIsLoadingSeason(false);
    }
    return null;
  };

  const handleToggleSeason = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isSeasonOpen) {
      setIsSeasonOpen(false);
      return;
    }
    const info = await loadSeason();
    if (info) {
      setIsSeasonOpen(true);
      return;
    }
    // 没有合集时，若有分P 就直接展开分P选集
    const pagesList = await loadPages();
    if (pagesList.length > 1) {
      setIsPagesExpanded(true);
      message.info(`该视频包含 ${pagesList.length} 个分P，已展开分P选集`);
    } else {
      message.info("该视频没有合集或分P");
    }
  };

  // 播放整个合集（按顺序入队），startIndex 指定从第几集开始
  const playSeasonFrom = (startIndex: number) => {
    if (seasonEpisodes.length === 0) return;
    const list = seasonEpisodes.map((video) => ({
      ...video,
      ugc_season: season || undefined,
    }));
    const index = Math.max(0, Math.min(startIndex, list.length - 1));
    replacePlaylistAndPlay(list);
    if (index > 0) {
      setCurrentVideo(list[index]);
    }
    message.success(
      index > 0
        ? `已加入合集 ${list.length} 个视频`
        : `开始播放合集，共 ${list.length} 个视频`,
    );
  };

  const handleTogglePages = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isPagesExpanded && pages.length === 0) {
      await loadPages();
    }
    setIsPagesExpanded(!isPagesExpanded);
  };

  const videoInfo = React.useMemo(
    () =>
      item
        ? {
            aid: item.id,
            bvid: item.bvid,
            cid: selectedCid || item.cid || 0,
            duration: item.duration,
          }
        : null,
    [item, selectedCid]
  );

  const { reportPlay, reportPause, reportEnded, reportClose } =
    useBilibiliHeartbeat({
      apiClient,
      artRef,
      videoInfo,
      isPlaying,
    });

  React.useEffect(() => {
    setSelectedCid(item.cid || 0);
  }, [item.cid]);



  const handleOpenVideo = () => {
    // 在VSCode扩展中不能打开网页，仅用于阻止事件
  };

  const playByCid = async (targetCid?: number) => {
    // 直播：获取直播流地址并播放（直播条目没有 bvid，避免搜索结果时长异常时被误判）
    if (item.duration === 0 && !item.bvid && onGetLivePlayUrl) {
      setIsLoading(true);
      try {
        const result = await onGetLivePlayUrl(item.id);
        if (result.code === 0 && result.data?.durl?.[0]?.url) {
          setAudioCid(undefined);
          setVideoUrl(result.data.durl[0].url);
          setIsPlaying(true);
        } else {
          message.error("获取直播流失败");
        }
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (!onGetPlayUrl) {
      return;
    }

    const playCid = targetCid || selectedCid;
    if (targetCid) {
      setSelectedCid(targetCid);
    }

    setIsLoading(true);
    try {
      const result = await onGetPlayUrl(item.bvid, playCid);
      if (result.code === 0 && result.data?.durl?.[0]?.url) {
        const resolvedCid = result.data.cid || playCid;
        if (resolvedCid) {
          setSelectedCid(resolvedCid);
        }
        setAudioCid(resolvedCid);
        setVideoUrl(result.data.durl[0].url);

        // 获取弹幕
        const danmakuCid = result.data?.cid || playCid;
        if (onGetDanmaku && danmakuCid) {
          try {
            const danmakuRes = await onGetDanmaku(danmakuCid);
            if (danmakuRes.code === 0 && danmakuRes.data) {
              setDanmakuData(danmakuRes.data);
            }
          } catch (e) {
            console.error("获取弹幕失败", e);
          }
        }

        setIsPlaying(true);
      } else {
        const detail = result?.message
          ? `（${result.message}${result.code != null ? ` ${result.code}` : ""}）`
          : "";
        message.error(`视频播放失败，请稍后重试${detail}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handlePlayClick = (e: React.MouseEvent, targetCid?: number) => {
    e.stopPropagation();
    if (onPlayClick) {
      onPlayClick({
        ...item,
        cid: targetCid || selectedCid || item.cid || 0,
        pages: pages.length > 0 ? pages : item.pages,
        ugc_season: season || item.ugc_season,
      });
      return;
    }
    // 不再和播放请求并发拉取详情：两个 getVideoInfo 同时发出会触发 B 站 412
    void playByCid(targetCid);
  };

  const handleArtInstance = (art: Artplayer) => {
    artRef.current = art;
  };

  const handleArtPlay = () => {
    reportPlay();
  };

  const handleArtPause = () => {
    reportPause();
  };

  const handleCloseVideo = (e: React.MouseEvent) => {
    e.stopPropagation();

    reportClose();

    if (artRef.current) {
      artRef.current.destroy(true);
      artRef.current = null;
    }
    setIsPlaying(false);
    setVideoUrl(null);
    setDanmakuData("");
  };

  const handleArtEnded = () => {
    reportEnded();
    if (pages.length > 1) {
      const currentIdx = pages.findIndex((p) => p.cid === selectedCid);
      if (currentIdx >= 0 && currentIdx < pages.length - 1) {
        const nextP = pages[currentIdx + 1];
        setSelectedCid(nextP.cid);
        void playByCid(nextP.cid);
      }
    }
  };

  const handleAddToWatchLater = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (item.duration !== 0 && onAddToWatchLater && item.bvid) {
      onAddToWatchLater(item.bvid);
    }
  };

  const handleAddToPlaylist = (e: React.MouseEvent) => {
    e.stopPropagation();

    addToPlaylist({
      ...item,
      cid: selectedCid || item.cid || 0,
      pages: pages.length > 0 ? pages : item.pages,
      ugc_season: season || item.ugc_season,
    });
    message.success("已加入播放列表");
  };

  const handleDeleteFromWatchLater = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDeleteFromWatchLater && item.id) {
      onDeleteFromWatchLater(item.id.toString());
    }
  };

  const { is_folder, media_count } = item;

  return (
    <div
      className="video-card"
      ref={cardRef}
      onClick={handleOpenVideo}
      onMouseEnter={() => void prefetchSeason()}
    >
      {/* 封面区域 */}
      <div className="video-cover">
        {isPlaying && videoUrl ? (
          // 视频播放器
          <div className="video-player-container">
            <div className="video-player" onClick={(e) => e.stopPropagation()}>
              <ArtPlayerComponent
                key={videoUrl}
                url={videoUrl}
                bvid={item.bvid}
                cid={audioCid}
                danmakuData={danmakuData}
                isLive={item.duration === 0 && !item.bvid}
                autoSize={false}
                progress={selectedCid === item.cid ? item.progress : undefined}
                getInstance={handleArtInstance}
                onPlay={handleArtPlay}
                onPause={handleArtPause}
                onEnded={handleArtEnded}
              />
            </div>
            <div className="video-close-btn" onClick={handleCloseVideo}>
              <CloseCircleOutlined />
            </div>
          </div>
        ) : (
          <>
            <img
              src={
                item.pic ||
                "https://i0.hdslb.com/bfs/static/jinkela/space/assets/fav-cover.png"
              }
              alt={item.title}
              referrerPolicy="no-referrer"
            />
            {/* 播放图标 - hover 时显示 */}
            {!is_folder && (
              <div
                className="video-play-icon"
                onClick={handlePlayClick}
                style={{ pointerEvents: "auto", cursor: "pointer" }}
                title={item.duration === 0 ? "进入直播间" : "播放"}
              >
                {isLoading ? <LoadingOutlined spin /> : <PlayCircleFilled />}
              </div>
            )}
            {/* 操作按钮区域 - hover 时显示 */}
            {!is_folder && (
              <div className="video-hover-actions">
                {/* 待看列表的删除按钮 */}
                {onDeleteFromWatchLater && (
                  <div
                    className="video-action-btn"
                    onClick={handleDeleteFromWatchLater}
                    title="移除待看"
                  >
                    <DeleteOutlined />
                  </div>
                )}

                {/* 加入待看按钮 */}
                {item.duration !== 0 && item.bvid && onAddToWatchLater && (
                  <div
                    className="video-action-btn"
                    onClick={handleAddToWatchLater}
                    title="稍后再看"
                  >
                    <ClockCircleOutlined />
                  </div>
                )}
                {/* 加入播放列表按钮 */}
                <div
                  className="video-action-btn"
                  onClick={handleAddToPlaylist}
                  title="加入播放列表"
                >
                  <PlusCircleOutlined />
                </div>
                {/* 合集播放按钮 */}
                {item.duration !== 0 && (
                  <div
                    className="video-action-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleToggleSeason(e);
                    }}
                    title="合集/分P选集"
                  >
                    {isLoadingSeason ? (
                      <LoadingOutlined spin />
                    ) : (
                      <UnorderedListOutlined />
                    )}
                  </div>
                )}
              </div>
            )}
            {/* 封面左下角：播放量/视频数 */}
            <div className="video-stats-overlay">
              {is_folder ? (
                <span>共{media_count}个视频</span>
              ) : (
                <>
                  <span>
                    <PlayCircleOutlined /> {formatCount(item.stat.view)}
                  </span>
                  <span>
                    <MessageOutlined /> {formatCount(item.stat.danmaku)}
                  </span>
                </>
              )}
            </div>
            {/* 封面右下角：时长 (收藏夹不显示) */}
            {!is_folder && item.duration === 0 && item.is_followed === 1 && (
              <div className="video-followed-tag">我的关注</div>
            )}
            {!is_folder && (
              <div className="video-duration">
                {item.progress === -1 || item.viewed
                  ? "已播放"
                  : item.progress && item.progress > 0 && item.duration
                    ? `${formatDuration(item.progress)} / ${formatDuration(item.duration)}`
                    : formatDuration(item.duration)}
              </div>
            )}
            {!is_folder &&
              (item.viewed ||
                (item.progress !== undefined && item.progress !== 0)) && (
                <div className="video-progress-bar">
                  <div
                    className="video-progress-fill"
                    style={{
                      width:
                        item.progress === -1
                          ? "100%"
                          : item.progress && item.duration
                            ? `${Math.min(100, (item.progress / item.duration) * 100)}%`
                            : item.viewed
                              ? "100%"
                              : "0%",
                    }}
                  />
                </div>
              )}
          </>
        )}
      </div>

      {/* 标题 */}
      <div
        className="video-title"
        title={item.title}
        onClick={(e) => handlePlayClick(e)}
      >
        {item.title}
      </div>

      {/* 合集入口（悬停预取后直接展示） */}
      {season && seasonEpisodes.length > 0 && (
        <div
          className={`video-season-chip ${isSeasonOpen ? "active" : ""}`}
          onClick={handleToggleSeason}
          title={`合集：${season.title || "选集"}，共 ${seasonEpisodes.length} 集`}
        >
          <PlaySquareOutlined />
          <span className="season-chip-text">
            合集 · {season.title || "选集"} ({seasonEpisodes.length})
          </span>
          <span className={`toggle-icon ${isSeasonOpen ? "expanded" : ""}`}>
            ▼
          </span>
        </div>
      )}

      {/* 集合视频选集展开按钮 */}
      {/* 集合视频选集展开按钮 */}
      {isMultiP && (
        <div
          className="video-pages-toggle"
          onClick={handleTogglePages}
        >
          <span>分P选集 ({totalPagesCount})</span>
          {isLoadingPages ? (
            <LoadingOutlined spin style={{ fontSize: 12, marginLeft: 4 }} />
          ) : (
            <span className={`toggle-icon ${isPagesExpanded ? "expanded" : ""}`}>
              ▼
            </span>
          )}
        </div>
      )}

      {/* 展开的分P列表 */}
      {isMultiP && isPagesExpanded && (
        <div className="video-card-pages-list">
          {pages.length > 0 ? (
            pages.map((page) => (
              <div
                key={page.cid}
                className={`video-card-page-item ${selectedCid === page.cid ? "active" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedCid(page.cid);
                  handlePlayClick(e, page.cid);
                }}
              >
                <div className="page-item-left">
                  <span className="page-index">P{page.page}</span>
                  <span className="page-part-title" title={page.part}>
                    {page.part}
                  </span>
                </div>
                <span className="page-item-duration">
                  {formatDuration(page.duration)}
                </span>
              </div>
            ))
          ) : (
            <div style={{ padding: "8px 12px", color: "#999", fontSize: 12 }}>
              {isLoadingPages ? "正在加载分P列表..." : "暂无分P信息"}
            </div>
          )}
        </div>
      )}

      {/* 展开的合集列表 */}
      {season && isSeasonOpen && (
        <div className="video-card-pages-list video-card-season-list">
          <div className="video-season-header">
            <span className="video-season-tip">
              点击单集播放，或一次加入整个合集
            </span>
            <span
              className="video-season-play-all"
              onClick={(e) => {
                e.stopPropagation();
                playSeasonFrom(0);
              }}
            >
              播放全部
            </span>
          </div>
          {seasonEpisodes.map((episode, index) => (
            <div
              key={`${episode.bvid}-${index}`}
              className="video-card-page-item"
              onClick={(e) => {
                e.stopPropagation();
                playSeasonFrom(index);
              }}
              title={episode.title}
            >
              <div className="page-item-left">
                <span className="page-index">{index + 1}</span>
                <span className="page-part-title">{episode.title}</span>
              </div>
              <span className="page-item-duration">
                {formatDuration(episode.duration || 0)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 底部信息 */}
      <div className="video-footer">
        {is_folder ? (
          <span className="video-author" style={{ color: "#999" }}>
            创建于 {dayjs.unix(item.pubdate).format("YYYY-MM-DD")}
          </span>
        ) : (
          <>
            {item.owner.face && (
              <img
                className="video-avatar clickable"
                src={item.owner.face}
                alt={item.owner.name}
                referrerPolicy="no-referrer"
                onClick={(e) => {
                  e.stopPropagation();
                  onUserClick?.(item.owner);
                }}
              />
            )}
            <span
              className="video-author clickable"
              onClick={(e) => {
                e.stopPropagation();
                onUserClick?.(item.owner);
              }}
            >
              {item.owner.name}
            </span>
            <span className="video-dot">·</span>
            <span className="video-date">
              {item.pub_time || dayjs.unix(item.pubdate).format("YYYY-MM-DD")}
            </span>
          </>
        )}
      </div>
    </div>
  );
};

export default React.memo(VideoCard);
