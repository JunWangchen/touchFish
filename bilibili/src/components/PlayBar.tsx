/*
 * @Description: 悬浮播放条组件
 */
import React, { useRef, useEffect, useMemo, useCallback } from "react";
import {
  OrderedListOutlined,
  PlaySquareOutlined,
  UnorderedListOutlined,
  CloseOutlined,
  DeleteOutlined,
  LoadingOutlined,
  PauseOutlined,
  CaretRightOutlined,
  PlayCircleFilled,
  CommentOutlined,
} from "@ant-design/icons";
import type { BilibiliListItem } from "../types/bilibili";
import { usePlayerStore } from "../store/player";
import { useRequest } from "../hooks/useRequest";
import { BilibiliApi } from "../api";
import { motion, AnimatePresence } from "framer-motion";
import ArtPlayerComponent from "./ArtPlayerComponent";
import Artplayer from "artplayer";
import { App, Button } from "antd";
import { useBilibiliHeartbeat } from "../hooks/useBilibiliHeartbeat";
import { flattenSeasonEpisodes } from "../utils/season";

const PlayBar: React.FC = () => {
  const { message } = App.useApp();
  const {
    currentVideo,
    videoUrl,
    isPlaying,
    playlist,
    isPlaylistOpen,
    isEpisodesOpen,
    isDanmakuOpen,
    togglePlay,
    closePlayer,
    closePlaylist,
    togglePlaylistOpen,
    toggleEpisodesOpen,
    setEpisodesOpen,
    toggleDanmakuOpen,
    setCurrentVideo,
    setVideoUrl,
    setIsPlaying,
    removeFromPlaylist,
    clearPlaylist,
    playNext,
  } = usePlayerStore();

  const currentP = useMemo(() => {
    if (!currentVideo?.pages || currentVideo.pages.length <= 1) return null;
    return (
      currentVideo.pages.find((p) => p.cid === currentVideo.cid) ||
      currentVideo.pages[0]
    );
  }, [currentVideo?.pages, currentVideo?.cid]);

  const hasPages = Boolean(currentVideo?.pages && currentVideo.pages.length > 1);

  const seasonEpisodes = useMemo(
    () =>
      currentVideo
        ? flattenSeasonEpisodes(currentVideo.ugc_season, currentVideo)
        : [],
    [currentVideo],
  );

  const hasSeason = seasonEpisodes.length > 0;
  const hasEpisodes = hasPages || hasSeason;

  const currentSeasonIndex = useMemo(() => {
    if (!currentVideo || seasonEpisodes.length === 0) return -1;
    return seasonEpisodes.findIndex(
      (episode) =>
        (episode.bvid && episode.bvid === currentVideo.bvid) ||
        episode.id === currentVideo.id,
    );
  }, [seasonEpisodes, currentVideo]);

  // 播放列表打开时默认展开选集面板，但允许用户单独关闭
  useEffect(() => {
    if (!hasEpisodes) {
      setEpisodesOpen(false);
      return;
    }
    if (isPlaylistOpen) {
      setEpisodesOpen(true);
    }
  }, [isPlaylistOpen, hasEpisodes, currentVideo?.id, setEpisodesOpen]);

  // 播放器关闭后重置面板状态，避免下次播放时残留展开
  useEffect(() => {
    if (!currentVideo) {
      setEpisodesOpen(false);
    }
  }, [currentVideo, setEpisodesOpen]);

  // 从选集面板选择某一集：只播放选中的这一集，不改变播放列表
  const handlePlaySeasonEpisode = (index: number) => {
    const episode = seasonEpisodes[index];
    if (!episode) return;
    const season = currentVideo?.ugc_season;
    setCurrentVideo({ ...episode, ugc_season: season || undefined });
  };

  // 播放列表条目中的多P/多集信息统一展示
  const getEpisodeMeta = (video: BilibiliListItem) => {
    const parts: string[] = [];
    if (video.pages && video.pages.length > 1) {
      parts.push(
        video.is_bangumi
          ? `${video.pages.length} 集`
          : `${video.pages.length} 分P`,
      );
    }
    if (video.ugc_season) {
      const seasonCount = flattenSeasonEpisodes(video.ugc_season, video).length;
      parts.push(
        seasonCount > 0
          ? `合集：${video.ugc_season.title}（${seasonCount} 集）`
          : `合集：${video.ugc_season.title}`,
      );
    }
    return parts.join(" · ");
  };

  const videoRef = useRef<Artplayer | null>(null);
  const requestSeqRef = useRef(0);
  const lastVideoIdRef = useRef<number | null>(null);
  const lastVideoCidRef = useRef<number | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [danmakuData, setDanmakuData] = React.useState<string>("");

  const { request } = useRequest();
  const apiClient = useMemo(() => new BilibiliApi(request), [request]);

  const videoInfo = React.useMemo(
    () =>
      currentVideo
        ? {
            aid: currentVideo.id,
            bvid: currentVideo.bvid,
            cid: currentVideo.cid || 0,
            duration: currentVideo.duration,
            is_bangumi: currentVideo.is_bangumi,
          }
        : null,
    [currentVideo]
  );

  const {
    reportPlay,
    reportPause,
    reportEnded,
    setIgnorePause,
    resetState,
  } = useBilibiliHeartbeat({
    apiClient,
    artRef: videoRef,
    videoInfo,
    isPlaying,
  });

  const handlePlaybackFailure = useCallback(
    (
      video: NonNullable<typeof currentVideo>,
      error: unknown,
      options?: {
        removeFailedLive?: boolean;
        messageText?: string;
      },
    ) => {
      if (usePlayerStore.getState().currentVideo?.id !== video.id) {
        return;
      }

      console.error("Playback failed:", error);
      requestSeqRef.current += 1;
      setIsLoading(false);
      setVideoUrl(null);
      setDanmakuData("");
      setIsPlaying(false);
      setIgnorePause(false);

      if (video.duration === 0 && options?.removeFailedLive) {
        removeFromPlaylist(video.id);
      }

      if (options?.messageText) {
        message.error(options.messageText);
      }
    },
    [message, removeFromPlaylist, setIsPlaying, setVideoUrl, setIgnorePause],
  );

  const fetchPlayUrl = useCallback(
    async (video: typeof currentVideo) => {
      if (!video) return;

      const requestId = ++requestSeqRef.current;
      const isStaleRequest = () =>
        requestId !== requestSeqRef.current ||
        usePlayerStore.getState().currentVideo?.id !== video.id;

      resetState();
      setIsLoading(true);

      try {
        if (!video.is_bangumi && video.duration === 0) {
          const result = await apiClient.getLivePlayUrl(video.id);
          if (
            !isStaleRequest() &&
            result.code === 0 &&
            result.data?.durl?.[0]?.url
          ) {
            setVideoUrl(result.data.durl[0].url);
            setDanmakuData("");
          } else if (!isStaleRequest()) {
            handlePlaybackFailure(video, result, {
              removeFailedLive: true,
              messageText: "直播播放失败，已从播放列表移除",
            });
          }
          return;
        }

        let currentCid = video.cid;
        let currentPages = video.pages;

        // 如果没有 pages 列表，或者没有 cid，我们通过 getVideoInfo 获取；番剧走 PGC 接口，不需要补全
        if (!video.is_bangumi && (!currentPages || currentPages.length === 0 || !currentCid)) {
          try {
            const infoRes = await apiClient.getVideoInfo(video.bvid);
            if (infoRes.code === 0 && infoRes.data) {
              const infoData = infoRes.data;
              const pagesList = infoData.pages || [];
              currentPages = pagesList;
              if (!currentCid || !pagesList.some((p: any) => p.cid === currentCid)) {
                currentCid = infoData.cid || pagesList[0]?.cid || 0;
              }

              // 同步更新 store 中的当前播放视频与 playlist，以便保存 pages
              const updatedVideo = {
                ...video,
                id: infoData.aid || video.id,
                cid: currentCid,
                pages: currentPages,
                ugc_season: infoData.ugc_season || video.ugc_season,
              };

              // 同步修改 ref，防止下一个 useEffect 重复触发
              lastVideoIdRef.current = updatedVideo.id;
              lastVideoCidRef.current = updatedVideo.cid;

              setCurrentVideo(updatedVideo);

              const { playlist } = usePlayerStore.getState();
              const updatedPlaylist = playlist.map((item) =>
                item.id === video.id
                  ? {
                      ...item,
                      id: infoData.aid || item.id,
                      cid: currentCid,
                      pages: currentPages,
                      ugc_season: infoData.ugc_season || item.ugc_season,
                    }
                  : item
              );
              usePlayerStore.getState().setPlaylist(updatedPlaylist);
            }
          } catch (e) {
            console.error("后台补全视频分P信息失败", e);
          }
        } else if (!video.ugc_season && !video.is_bangumi) {
          // pages 已存在时后台补一次合集信息，避免阻塞起播
          void (async () => {
            try {
              const infoRes = await apiClient.getVideoInfo(video.bvid);
              const season = infoRes?.data?.ugc_season;
              if (infoRes?.code !== 0 || !season || isStaleRequest()) return;

              const state = usePlayerStore.getState();
              if (
                state.currentVideo?.id === video.id &&
                !state.currentVideo.ugc_season
              ) {
                usePlayerStore.setState({
                  currentVideo: { ...state.currentVideo, ugc_season: season },
                });
              }
              usePlayerStore
                .getState()
                .setPlaylist(
                  usePlayerStore
                    .getState()
                    .playlist.map((item) =>
                      item.id === video.id
                        ? { ...item, ugc_season: item.ugc_season || season }
                        : item
                    )
                );
            } catch (e) {
              console.error("后台补全合集信息失败", e);
            }
          })();
        }

        const playCid = currentCid || video.cid;
        const result = video.is_bangumi
          ? await apiClient.getBangumiPlayUrl(
              video.bvid,
              playCid,
              video.bangumi_ep_id,
            )
          : await apiClient.getPlayUrl(video.bvid, playCid);
        if (
          !isStaleRequest() &&
          result.code === 0 &&
          result.data?.durl?.[0]?.url
        ) {
          setVideoUrl(result.data.durl[0].url);

          try {
            const danmakuCid = result.data?.cid || playCid;
            if (!danmakuCid) {
              setDanmakuData("");
            } else {
              const danmakuRes = await apiClient.getDanmaku(danmakuCid);
              if (!isStaleRequest() && danmakuRes.code === 0) {
                setDanmakuData(danmakuRes.data);
              }
            }
          } catch (error) {
            console.error("获取弹幕失败", error);
          }
        } else if (!isStaleRequest()) {
          const detail = result?.message
            ? `（${result.message}${result.code != null ? ` ${result.code}` : ""}）`
            : "";
          handlePlaybackFailure(video, result, {
            messageText: `视频播放失败，请稍后重试${detail}`,
          });
        }
      } catch (error) {
        if (!isStaleRequest()) {
          handlePlaybackFailure(video, error, {
            removeFailedLive: video.duration === 0,
            messageText:
              video.duration === 0
                ? "直播播放失败，已从播放列表移除"
                : "视频播放失败，请稍后重试",
          });
        }
      } finally {
        if (requestId === requestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [apiClient, handlePlaybackFailure, setVideoUrl, setCurrentVideo, resetState],
  );

  useEffect(() => {
    if (!currentVideo) {
      requestSeqRef.current += 1;
      lastVideoIdRef.current = null;
      lastVideoCidRef.current = null;
      setIgnorePause(false);
      resetState();
      setIsLoading(false);
      setDanmakuData("");
      setVideoUrl(null);
      videoRef.current = null;
      return;
    }

    if (
      currentVideo.id !== lastVideoIdRef.current ||
      currentVideo.cid !== lastVideoCidRef.current
    ) {
      setIgnorePause(true);
      resetState(); // 重置去重引用，确保新视频事件能正常上报
      lastVideoIdRef.current = currentVideo.id;
      lastVideoCidRef.current = currentVideo.cid;
      setDanmakuData("");
      fetchPlayUrl(currentVideo);
    }
  }, [currentVideo, fetchPlayUrl, setVideoUrl, setIgnorePause, resetState]);

  useEffect(() => {
    if (videoRef.current) {
      const art = videoRef.current;
      if (isPlaying) {
        if (!art.playing) {
          art.play().catch((err) => {
            console.warn("自动播放失败（可能受浏览器策略限制）:", err);
            setIsPlaying(false);
            message.warning("自动播放受限，请手动点击播放");
          });
        }
      } else {
        if (art.playing) {
          art.pause();
        }
      }
    }
  }, [isPlaying, message, setIsPlaying]);



  const handlePlayVideo = (video: typeof currentVideo) => {
    if (video) {
      setIgnorePause(true);
      setDanmakuData("");
      setCurrentVideo(video);
    }
  };

  const handlePlayPause = () => {
    if (currentVideo) {
      if (!videoUrl && !isLoading) {
        fetchPlayUrl(currentVideo);
      }
      togglePlay();
    }
  };

  const handleVideoEnded = useCallback(() => {
    const { currentVideo: playingVideo, playlist: queue } =
      usePlayerStore.getState();

    if (!playingVideo) {
      setIsPlaying(false);
      return;
    }

    reportEnded();

    // 如果当前视频有多P且未到最后一P，优先续播下一分P
    if (playingVideo.pages && playingVideo.pages.length > 1) {
      const currentCidIndex = playingVideo.pages.findIndex(
        (page) => page.cid === playingVideo.cid
      );
      if (
        currentCidIndex >= 0 &&
        currentCidIndex < playingVideo.pages.length - 1
      ) {
        const nextP = playingVideo.pages[currentCidIndex + 1];
        setIgnorePause(true);
        setCurrentVideo({
          ...playingVideo,
          cid: nextP.cid,
          progress: 0,
          ...(nextP.bvid ? { bvid: nextP.bvid } : {}),
          ...(nextP.ep_id ? { bangumi_ep_id: nextP.ep_id } : {}),
        });
        return;
      }
    }

    const currentIndex = queue.findIndex((video) => video.id === playingVideo.id);
    if (currentIndex === -1 || currentIndex >= queue.length - 1) {
      setIsPlaying(false);
      setIgnorePause(false);
      return;
    }

    setIgnorePause(true);
    playNext();
  }, [playNext, setIsPlaying, reportEnded, setIgnorePause, setCurrentVideo]);



  const handleArtInstance = useCallback(
    (art: Artplayer) => {
      videoRef.current = art;

      if (usePlayerStore.getState().isPlaying) {
        const handlePlayError = (err: any) => {
          console.warn("Artplayer 初始化自动播放失败（可能受浏览器策略限制）:", err);
          setIsPlaying(false);
          message.warning("自动播放受限，请手动点击播放");
        };

        art.play().then(() => setIsPlaying(true)).catch(handlePlayError);
        art.once("ready", () => {
          art.play().then(() => setIsPlaying(true)).catch(handlePlayError);
        });
      }
    },
    [setIsPlaying, message],
  );

  const handleArtPlay = useCallback(() => {
    const shouldUpdate = reportPlay();
    if (shouldUpdate) {
      setIsPlaying(true);
    }
  }, [setIsPlaying, reportPlay]);

  const handleArtPause = useCallback(() => {
    const shouldUpdate = reportPause();
    if (shouldUpdate) {
      setIsPlaying(false);
    }
  }, [setIsPlaying, reportPause]);

  const handleArtError = useCallback(
    (
      error: unknown,
      context: {
        mediaId?: number;
        url: string;
        isLive: boolean;
      },
    ) => {
      if (!context.isLive || !context.mediaId) {
        return;
      }

      const failedVideo = usePlayerStore
        .getState()
        .playlist.find((video) => video.id === context.mediaId);

      if (!failedVideo) {
        return;
      }

      handlePlaybackFailure(failedVideo, error, {
        removeFailedLive: true,
        messageText: "直播播放失败，已从播放列表移除",
      });
    },
    [handlePlaybackFailure],
  );

  const style = useMemo(
    () =>
      ({
        width: "100%",
        height: "100%",
        minHeight: "0",
        pointerEvents: "auto",
      }) as React.CSSProperties,
    [],
  );

  useEffect(() => {
    if (!videoUrl || !videoRef.current) return;
    const timer = setTimeout(() => {
      videoRef.current?.autoSize();
    }, 100);
    return () => clearTimeout(timer);
  }, [videoUrl]);

  if (!currentVideo && !isPlaylistOpen) return null;

  return (
    <>
      <div
        className={`playbar playbar-expanded ${
          isPlaylistOpen ? "playbar-playlist-open" : ""
        } ${!currentVideo ? "playbar-no-video" : ""}`}
      >
        <AnimatePresence>
          {isPlaylistOpen && (
            <motion.div
              className="playbar-playlist-inner"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <div className="playbar-playlist-header">
                <span className="playbar-playlist-title">
                  播放列表 ({playlist.length})
                </span>
                <div style={{ display: "flex", gap: 8 }}>
                  {playlist.length > 0 && (
                    <Button
                      color="red"
                      variant="filled"
                      onClick={clearPlaylist}
                      title="清空列表"
                      shape="circle"
                    >
                      <DeleteOutlined />
                    </Button>
                  )}
                  <Button
                    type="text"
                    onClick={closePlaylist}
                    title="隐藏播放列表"
                    shape="circle"
                  >
                    <CloseOutlined />
                  </Button>
                </div>
              </div>
              <div className="playbar-playlist-content">
                {playlist.length === 0 ? (
                  <div className="playbar-playlist-empty">暂无视频</div>
                ) : (
                  playlist.map((video) => (
                    <div className="playbar-playlist-row" key={video.id}>
                      <div
                        className={`playbar-playlist-item ${
                          currentVideo?.id === video.id ? "active" : ""
                        }`}
                        onClick={() => handlePlayVideo(video)}
                      >
                        <img
                          src={video.pic}
                          alt={video.title}
                          referrerPolicy="no-referrer"
                        />
                        <div className="playbar-playlist-item-info">
                          <div className="playbar-playlist-item-title">
                            {video.title}
                          </div>
                          <div className="playbar-playlist-item-author">
                            {video.owner.name}
                          </div>
                          {getEpisodeMeta(video) ? (
                            <div className="playbar-playlist-item-episodes">
                              {getEpisodeMeta(video)}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        className="playbar-playlist-item-remove"
                        type="text"
                        size="small"
                        title="从此列表移除"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromPlaylist(video.id);
                          message.success("已从播放列表移除");
                        }}
                      >
                        <CloseOutlined />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 选集面板：分P 与 合集(多集) 统一展示 */}
        {isEpisodesOpen && currentVideo && hasEpisodes && (
          <div className="playbar-pages-panel">
            <div className="playbar-pages-header">
              <span
                className="playbar-pages-title"
                title={
                  hasSeason
                    ? `合集：${currentVideo.ugc_season?.title || "选集"}`
                    : undefined
                }
              >
                选集 (
                {hasSeason
                  ? seasonEpisodes.length
                  : currentVideo.pages?.length || 0}
                )
                {hasSeason
                  ? currentSeasonIndex >= 0 &&
                    ` · 当前 第 ${currentSeasonIndex + 1} 集`
                  : currentP &&
                    (currentVideo.is_bangumi
                      ? ` · 当前 第 ${currentP.page} 集`
                      : ` · 当前 P${currentP.page}`)}
              </span>
              <span
                style={{ cursor: "pointer", marginLeft: "auto", padding: "0 4px" }}
                onClick={() => setEpisodesOpen(false)}
                title="关闭选集面板"
              >
                <CloseOutlined />
              </span>
            </div>
            {hasSeason && (
              <>
                {hasPages && (
                  <div className="playbar-pages-group-title">
                    合集 · {currentVideo.ugc_season?.title || "选集"} (
                    {seasonEpisodes.length})
                  </div>
                )}
                <div className="playbar-pages-content">
                  {seasonEpisodes.map((episode, index) => (
                    <div
                      key={`${episode.bvid}-${index}`}
                      className={`playbar-page-item ${
                        currentSeasonIndex === index ? "active" : ""
                      }`}
                      onClick={() => handlePlaySeasonEpisode(index)}
                      title={episode.title}
                    >
                      <span className="page-num">{index + 1}</span>
                      <span className="page-part" title={episode.title}>
                        {episode.title}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {hasPages && (
              <>
                {hasSeason && (
                  <div className="playbar-pages-group-title">
                    分P ({currentVideo.pages?.length || 0})
                  </div>
                )}
                <div className="playbar-pages-content">
                  {currentVideo.pages?.map((page, index) => (
                    <div
                      key={`${page.cid}-${index}`}
                      className={`playbar-page-item ${
                        currentVideo.cid === page.cid ? "active" : ""
                      }`}
                      onClick={() => {
                        setCurrentVideo({
                          ...currentVideo,
                          cid: page.cid,
                          progress: 0,
                          // 番剧/影视分集需要同步 bvid 与 ep_id，才能请求对应剧集的播放地址
                          ...(page.bvid ? { bvid: page.bvid } : {}),
                          ...(page.ep_id ? { bangumi_ep_id: page.ep_id } : {}),
                          ...(currentVideo.is_bangumi && page.part
                            ? { title: page.part }
                            : {}),
                        });
                      }}
                      title={page.part}
                    >
                      <span className="page-num">
                        {currentVideo.is_bangumi ? index + 1 : `P${page.page}`}
                      </span>
                      <span className="page-part" title={page.part}>
                        {page.part}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <div className="playbar-bottom">
          <div className="playbar-video-wrapper">
            {currentVideo ? (
              <div
                className="playbar-video"
                style={{ width: "100%", height: "100%", position: "relative" }}
              >
                {isLoading && (
                  <div
                    className="playbar-video-loading"
                    style={{
                      position: "absolute",
                      zIndex: 10,
                      background: "rgba(0,0,0,0.5)",
                      width: "100%",
                      height: "100%",
                    }}
                  >
                    <LoadingOutlined
                      spin
                      style={{ fontSize: 24, color: "#fff" }}
                    />
                  </div>
                )}

                {videoUrl && (
                  <ArtPlayerComponent
                    url={videoUrl}
                    mediaId={currentVideo.id}
                    bvid={currentVideo.bvid}
                    cid={currentVideo.cid}
                    danmakuData={danmakuData}
                    isLive={currentVideo.duration === 0 && !currentVideo.is_bangumi}
                    progress={currentVideo.progress}
                    isDanmakuOpen={isDanmakuOpen}
                    getInstance={handleArtInstance}
                    onPlay={handleArtPlay}
                    onPause={handleArtPause}
                    onEnded={handleVideoEnded}
                    onError={handleArtError}
                    style={style}
                    controls
                  />
                )}

                {!videoUrl && !isLoading && (
                  <div
                    className="playbar-video playbar-video-poster"
                    onClick={handlePlayPause}
                    title="点击播放 / 重试"
                    role="button"
                    tabIndex={0}
                  >
                    <img
                      src={currentVideo.pic}
                      alt={currentVideo.title}
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )}

              </div>
            ) : (
              <div className="playbar-video-loading">
                <PlayCircleFilled style={{ fontSize: 24, opacity: 0.5 }} />
              </div>
            )}

          </div>

          <div className="playbar-info">
            {currentVideo ? (
              <div className="playbar-text-info">
                <div className="playbar-title" title={currentVideo.title}>
                  {currentVideo.title}
                  {currentP && (
                    <span
                      style={{
                        marginLeft: 6,
                        fontSize: 12,
                        color: "#fb7299",
                        fontWeight: "normal",
                      }}
                    >
                      P{currentP.page} {currentP.part}
                    </span>
                  )}
                </div>
                <div className="playbar-author" title={currentVideo.owner.name}>
                  {currentVideo.owner.name}
                </div>
              </div>
            ) : (
              <div className="playbar-title">暂无播放</div>
            )}
          </div>

          <Button
            color={isDanmakuOpen ? "primary" : "default"}
            variant="filled"
            onClick={() => {
              if (currentVideo) toggleDanmakuOpen();
            }}
            title={isDanmakuOpen ? "关闭弹幕" : "打开弹幕"}
            shape="circle"
          >
            <CommentOutlined />
          </Button>

          <Button
            color="default"
            variant="filled"
            onClick={handlePlayPause}
            title={isPlaying ? "暂停" : "播放"}
            shape="circle"
          >
            {isPlaying ? <PauseOutlined /> : <CaretRightOutlined />}
          </Button>

          {hasEpisodes && (
            <Button
              color={isEpisodesOpen ? "primary" : "default"}
              variant="filled"
              onClick={toggleEpisodesOpen}
              title={
                isEpisodesOpen
                  ? "隐藏选集"
                  : `选集 (${hasSeason ? seasonEpisodes.length : currentVideo?.pages?.length || 0})`
              }
              shape="circle"
            >
              {hasSeason ? <PlaySquareOutlined /> : <OrderedListOutlined />}
            </Button>
          )}

          {playlist.length > 0 && (
            <Button
              color={isPlaylistOpen ? "primary" : "default"}
              variant="filled"
              onClick={togglePlaylistOpen}
              title={
                isPlaylistOpen
                  ? `隐藏播放列表 (${playlist.length})`
                  : `打开播放列表 (${playlist.length})`
              }
              shape="circle"
            >
              <UnorderedListOutlined />
            </Button>
          )}

          <Button
            color="default"
            variant="filled"
            onClick={() => closePlayer()}
            title="关闭播放页"
            shape="circle"
          >
            <CloseOutlined />
          </Button>

        </div>
      </div>
    </>
  );
};

export default PlayBar;
