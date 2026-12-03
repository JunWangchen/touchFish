/*
 * @Description: 悬浮播放条组件
 */
import React, { useRef, useEffect, useMemo, useCallback } from "react";
import {
  UnorderedListOutlined,
  OrderedListOutlined,
  CloseOutlined,
  DeleteOutlined,
  LoadingOutlined,
  PauseOutlined,
  CaretRightOutlined,
  PlayCircleFilled,
  FullscreenExitOutlined,
  CommentOutlined,
  PlaySquareOutlined,
} from "@ant-design/icons";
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
    isExpanded,
    isDanmakuOpen,
    togglePlay,
    togglePlaylistOpen,
    toggleExpand,
    toggleDanmakuOpen,
    setCurrentVideo,
    setVideoUrl,
    setIsPlaying,
    removeFromPlaylist,
    clearPlaylist,
    playNext,
    replacePlaylistAndPlay,
  } = usePlayerStore();

  const [isPagesOpen, setIsPagesOpen] = React.useState(false);
  const [isSeasonOpen, setIsSeasonOpen] = React.useState(false);

  // 悬浮球拖拽状态
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const dragRef = React.useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  // 记录本次按下是否来自播放/暂停小圆钮，避免它同时触发展开
  const ignoreTapRef = React.useRef(false);

  const handleDragStart = (e: React.PointerEvent) => {
    if (isExpanded) return; // 展开时不拖拽
    ignoreTapRef.current = false;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
    setIsDragging(true);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 某些环境下不支持指针捕获，忽略即可
    }
  };

  const handleDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current.dragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
    if (!dragRef.current.moved) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width;
    const maxY = window.innerHeight - rect.height;
    const nx = Math.min(Math.max(0, dragRef.current.origX + dx), maxX);
    const ny = Math.min(Math.max(0, dragRef.current.origY + dy), maxY);
    setPos({ x: nx, y: ny });
  };

  // 指针捕获后 click 事件不会再落到内部元素，展开动作需要在这里处理
  const handleDragEnd = (e: React.PointerEvent) => {
    const wasDragging = dragRef.current.dragging;
    const wasMoved = dragRef.current.moved;
    dragRef.current.dragging = false;
    dragRef.current.moved = false;
    setIsDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!wasDragging || wasMoved || isExpanded) return;
    if (ignoreTapRef.current) {
      ignoreTapRef.current = false;
      return;
    }
    if (currentVideo) toggleExpand();
  };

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

  // 从合集面板选择某一集：整季入队并从该集开始播放
  const handlePlaySeasonEpisode = (index: number) => {
    if (seasonEpisodes.length === 0) return;
    const season = currentVideo?.ugc_season;
    const list = seasonEpisodes.map((video) => ({
      ...video,
      ugc_season: season || undefined,
    }));
    const target = Math.max(0, Math.min(index, list.length - 1));
    replacePlaylistAndPlay(list);
    if (target > 0) {
      setCurrentVideo(list[target]);
    }
    setIsSeasonOpen(false);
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
        if (video.duration === 0) {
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

        // 如果没有 pages 列表，或者没有 cid，我们通过 getVideoInfo 获取
        if (!currentPages || currentPages.length === 0 || !currentCid) {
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
        } else if (!video.ugc_season) {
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
        const result = await apiClient.getPlayUrl(video.bvid, playCid);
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
          handlePlaybackFailure(video, result, {
            messageText: "视频播放失败，请稍后重试",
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

  const handleExpandClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (currentVideo) {
      toggleExpand();
    }
  };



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
        pointerEvents: isExpanded ? "auto" : "none",
      }) as React.CSSProperties,
    [isExpanded],
  );

  useEffect(() => {
    if (videoRef.current) {
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.autoSize();
        }
      }, 100);
    }
  }, [isExpanded]);

  return (
    <>
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            className="playbar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={handleExpandClick}
          />
        )}
      </AnimatePresence>

      <div
        className={`playbar ${isExpanded ? "playbar-expanded" : ""} ${
          isPlaylistOpen ? "playbar-playlist-open" : ""
        }`}
        style={
          pos && !isExpanded
            ? {
                left: pos.x,
                top: pos.y,
                bottom: "auto",
                transform: "none",
                transition: isDragging ? "none" : undefined,
              }
            : undefined
        }
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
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
              </div>
              <div className="playbar-playlist-content">
                {playlist.length === 0 ? (
                  <div className="playbar-playlist-empty">暂无视频</div>
                ) : (
                  playlist.map((video) => (
                    <div
                      key={video.id}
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
                      </div>
                      <span
                        className="playbar-playlist-item-remove"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromPlaylist(video.id);
                        }}
                      >
                        <CloseOutlined />
                      </span>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 选集面板 */}
        {(isPagesOpen || isPlaylistOpen) && currentVideo && currentVideo.pages && currentVideo.pages.length > 1 && (
          <div className="playbar-pages-panel">
            <div className="playbar-pages-header">
              <span className="playbar-pages-title">
                选集 ({currentVideo.pages.length})
                {currentP && ` · 当前 P${currentP.page}`}
              </span>
              <span
                style={{ cursor: "pointer", marginLeft: "auto", padding: "0 4px" }}
                onClick={() => setIsPagesOpen(false)}
                title="关闭选集面板"
              >
                <CloseOutlined />
              </span>
            </div>
            <div className="playbar-pages-content">
              {currentVideo.pages.map((page) => (
                <div
                  key={page.cid}
                  className={`playbar-page-item ${currentVideo.cid === page.cid ? "active" : ""}`}
                  onClick={() => {
                    setCurrentVideo({
                      ...currentVideo,
                      cid: page.cid,
                      progress: 0,
                    });
                  }}
                  title={page.part}
                >
                  <span className="page-num">P{page.page}</span>
                  <span className="page-part" title={page.part}>{page.part}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 合集选集面板 */}
        {isSeasonOpen && seasonEpisodes.length > 0 && (
          <div className="playbar-pages-panel playbar-season-panel">
            <div className="playbar-pages-header">
              <span className="playbar-pages-title">
                合集 · {currentVideo?.ugc_season?.title || "选集"} (
                {seasonEpisodes.length})
              </span>
              <span
                style={{ cursor: "pointer", marginLeft: "auto", padding: "0 4px" }}
                onClick={() => setIsSeasonOpen(false)}
                title="关闭合集面板"
              >
                <CloseOutlined />
              </span>
            </div>
            <div className="playbar-pages-content">
              {seasonEpisodes.map((episode, index) => (
                <div
                  key={`${episode.bvid}-${index}`}
                  className={`playbar-page-item ${
                    currentVideo?.bvid === episode.bvid ? "active" : ""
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
                    isLive={currentVideo.duration === 0}
                    progress={currentVideo.progress}
                    isDanmakuOpen={isDanmakuOpen}
                    getInstance={handleArtInstance}
                    onPlay={handleArtPlay}
                    onPause={handleArtPause}
                    onEnded={handleVideoEnded}
                    onError={handleArtError}
                    style={style}
                    controls={isExpanded}
                  />
                )}

                {!videoUrl && !isLoading && (
                  <img
                    className="playbar-video"
                    src={currentVideo.pic}
                    alt={currentVideo.title}
                    referrerPolicy="no-referrer"
                  />
                )}
              </div>
            ) : (
              <div className="playbar-video-loading">
                <PlayCircleFilled style={{ fontSize: 24, opacity: 0.5 }} />
              </div>
            )}

            {/* 悬浮球 hover 播放/暂停按钮 */}
            {!isExpanded && currentVideo && (
              <div
                className="playbar-ball-toggle"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  ignoreTapRef.current = true;
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlayPause();
                }}
                title={isPlaying ? "暂停" : "播放"}
              >
                {isPlaying ? <PauseOutlined /> : <CaretRightOutlined />}
              </div>
            )}
          </div>

          {isExpanded && (
            <Button
              color="default"
              variant="filled"
              onClick={handleExpandClick}
              title="收起"
              shape="circle"
            >
              <FullscreenExitOutlined />
            </Button>
          )}

          <div className="playbar-info" onClick={handleExpandClick}>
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

          {seasonEpisodes.length > 0 && (
            <Button
              color={isSeasonOpen ? "primary" : "default"}
              variant="filled"
              onClick={() => {
                setIsSeasonOpen(!isSeasonOpen);
                setIsPagesOpen(false);
              }}
              title={`合集 (${seasonEpisodes.length})`}
              shape="circle"
            >
              <PlaySquareOutlined />
            </Button>
          )}

          {hasPages && (
            <Button
              color={isPagesOpen ? "primary" : "default"}
              variant="filled"
              onClick={() => {
                setIsPagesOpen(!isPagesOpen);
                setIsSeasonOpen(false);
              }}
              title={`分P选集 (${currentP ? `P${currentP.page}` : ""}/${currentVideo?.pages?.length || 0})`}
              shape="circle"
            >
              <OrderedListOutlined />
            </Button>
          )}

          <Button
            color={isPlaylistOpen ? "primary" : "default"}
            variant="filled"
            onClick={togglePlaylistOpen}
            title="播放列表"
            shape="circle"
          >
            <UnorderedListOutlined />
          </Button>
        </div>
      </div>
    </>
  );
};

export default PlayBar;
