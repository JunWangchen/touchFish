/*
 * @Description: B 站合集（ugc_season）工具
 */
import type {
  BilibiliListItem,
  BilibiliSeasonEpisode,
  BilibiliUgcSeason,
} from "../types/bilibili";

// 把合集剧集转换为播放列表条目
export const seasonEpisodeToItem = (
  episode: BilibiliSeasonEpisode,
  fallback: BilibiliListItem,
): BilibiliListItem | null => {
  const arc = episode.arc || {};
  const bvid = episode.bvid || arc.bvid || "";
  const id = episode.aid || arc.aid || 0;
  if (!bvid || !id) return null;

  const pages =
    episode.pages && episode.pages.length > 0 ? episode.pages : undefined;

  return {
    ...fallback,
    id,
    bvid,
    cid: episode.cid || arc.cid || pages?.[0]?.cid || 0,
    pic: episode.cover || arc.pic || fallback.pic,
    title: episode.title || arc.title || fallback.title,
    duration: episode.duration ?? arc.duration ?? fallback.duration,
    pubdate: arc.pubdate ?? fallback.pubdate,
    owner: arc.author?.name ? arc.author : fallback.owner,
    stat: {
      view: arc.stat?.view ?? 0,
      like: arc.stat?.like ?? 0,
      danmaku: arc.stat?.danmaku ?? 0,
    },
    pages,
    ugc_season: undefined,
    progress: 0,
    viewed: false,
  };
};

// 展开合集下的全部剧集
export const flattenSeasonEpisodes = (
  season: BilibiliUgcSeason | null | undefined,
  fallback: BilibiliListItem,
): BilibiliListItem[] => {
  if (!season) return [];
  return (season.sections || [])
    .flatMap((section) => section.episodes || [])
    .map((episode) => seasonEpisodeToItem(episode, fallback))
    .filter((video): video is BilibiliListItem => Boolean(video));
};
