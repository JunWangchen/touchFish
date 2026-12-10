/*
 * @Description: 番剧卡片与选集
 */
import React, { useCallback, useState } from "react";
import { App } from "antd";
import {
  LoadingOutlined,
  PlayCircleFilled,
  PlaySquareOutlined,
} from "@ant-design/icons";
import type { BilibiliListItem } from "../types/bilibili";
import { useRequest } from "../hooks/useRequest";
import { BilibiliApi } from "../api";
import { usePlayerStore } from "../store/player";

interface BangumiCardProps {
  item: BilibiliListItem;
}

const BangumiCard: React.FC<BangumiCardProps> = ({ item }) => {
  const { message } = App.useApp();
  const { request } = useRequest();
  const apiClient = React.useMemo(() => new BilibiliApi(request), [request]);
  const { replacePlaylistAndPlay, setCurrentVideo, currentVideo } =
    usePlayerStore();

  const [episodes, setEpisodes] = useState<BilibiliListItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const seasonId = item.bangumi_season_id || item.id;

  const loadEpisodes = useCallback(async () => {
    if (!seasonId) {
      message.warning("该番剧缺少 season_id");
      return;
    }
    setIsLoading(true);
    try {
      const res = await apiClient.getBangumiSeason(seasonId);
      const season = res?.result;
      const rawEpisodes =
        season?.episodes || season?.media_info?.episodes || [];
      const list: BilibiliListItem[] = rawEpisodes
        .filter((episode: any) => episode?.cid)
        .map((episode: any, index: number) => ({
          id: episode.aid || episode.ep_id || index + 1,
          bvid: episode.bvid || "",
          cid: episode.cid,
          uri: `https://www.bilibili.com/bangumi/play/ep${episode.ep_id || ""}`,
          pic: episode.cover || item.pic,
          title: episode.long_title || episode.title || `第 ${index + 1} 话`,
          duration: episode.duration || 0,
          pubdate: 0,
          owner: {
            mid: 0,
            name: item.title,
            face: item.owner.face || "",
          },
          stat: { view: 0, like: 0, danmaku: 0 },
          is_followed: 0,
          is_bangumi: true,
          bangumi_season_id: seasonId,
          bangumi_ep_id: episode.ep_id,
        }));

      if (list.length === 0) {
        message.warning("暂无可播放分集");
        return;
      }
      setEpisodes(list);
      setIsOpen(true);
    } catch (error) {
      console.error("加载番剧分集失败:", error);
      message.error("加载番剧分集失败");
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, item.owner.face, item.pic, item.title, message, seasonId]);

  const handleToggle = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    if (episodes.length > 0) {
      setIsOpen(true);
      return;
    }
    void loadEpisodes();
  };

  const playFrom = (index: number) => {
    if (episodes.length === 0) return;
    // 分集映射成分P选集，播放器里可直接切换，与普通视频分P一致
    const pages = episodes.map((episode, i) => ({
      cid: episode.cid,
      page: i + 1,
      part: episode.title,
      duration: episode.duration,
      bvid: episode.bvid,
      ep_id: episode.bangumi_ep_id,
    }));
    const list = episodes.map((episode) => ({ ...episode, pages }));
    replacePlaylistAndPlay(list);
    if (index > 0) {
      setCurrentVideo(list[index]);
    }
    message.success(
      index > 0
        ? `已加入 ${episodes.length} 集，开始播放第 ${index + 1} 集`
        : `开始播放，共 ${episodes.length} 集`,
    );
  };

  return (
    <div className="video-card bangumi-card">
      <div className="video-cover">
        <img
          src={item.pic}
          alt={item.title}
          referrerPolicy="no-referrer"
        />
        <div
          className="video-play-icon"
          onClick={handleToggle}
          style={{ pointerEvents: "auto", cursor: "pointer" }}
          title="查看选集"
        >
          {isLoading ? <LoadingOutlined spin /> : <PlayCircleFilled />}
        </div>
        <div className="video-stats-overlay">
          <span>{item.pub_time || "番剧"}</span>
        </div>
      </div>

      <div className="video-title" title={item.title} onClick={handleToggle}>
        {item.title}
      </div>

      <div
        className={`video-season-chip ${isOpen ? "active" : ""}`}
        onClick={handleToggle}
        title="展开番剧选集"
      >
        <PlaySquareOutlined />
        <span className="season-chip-text">
          {isLoading
            ? "正在加载选集..."
            : `番剧选集 (${episodes.length || "点击加载"})`}
        </span>
        <span className={`toggle-icon ${isOpen ? "expanded" : ""}`}>▼</span>
      </div>

      {isOpen && episodes.length > 0 && (
        <div className="video-card-pages-list video-card-season-list">
          <div className="video-season-header">
            <span className="video-season-tip">点击单集播放</span>
            <span
              className="video-season-play-all"
              onClick={(event) => {
                event.stopPropagation();
                playFrom(0);
              }}
            >
              播放全部
            </span>
          </div>
          {episodes.map((episode, index) => (
            <div
              key={`${episode.bvid}-${episode.cid}-${index}`}
              className={`video-card-page-item ${
                currentVideo?.cid === episode.cid &&
                currentVideo?.bvid === episode.bvid
                  ? "active"
                  : ""
              }`}
              onClick={(event) => {
                event.stopPropagation();
                playFrom(index);
              }}
              title={episode.title}
            >
              <div className="page-item-left">
                <span className="page-index">{index + 1}</span>
                <span className="page-part-title">{episode.title}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="video-footer">
        <span className="video-author">{item.owner.name}</span>
      </div>
    </div>
  );
};

export default React.memo(BangumiCard);
