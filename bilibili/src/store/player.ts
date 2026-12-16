/*
 * @Description: 播放状态管理
 */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { BilibiliListItem } from "../types/bilibili";

interface PlayerState {
  // 当前播放的视频
  currentVideo: BilibiliListItem | null;
  // 视频播放链接
  videoUrl: string | null;
  // 是否正在播放
  isPlaying: boolean;
  // 播放列表
  playlist: BilibiliListItem[];
  // 播放列表是否展开
  isPlaylistOpen: boolean;
  // 选集面板是否展开（分P / 合集）
  isEpisodesOpen: boolean;
  // 播放条是否展开
  isExpanded: boolean;
  // 弹幕是否打开
  isDanmakuOpen: boolean;

  // Actions
  setCurrentVideo: (video: BilibiliListItem | null) => void;
  setVideoUrl: (url: string | null) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setPlaylist: (list: BilibiliListItem[]) => void;
  addToPlaylist: (video: BilibiliListItem) => void;
  addListToPlaylist: (list: BilibiliListItem[]) => void;
  replacePlaylistAndPlay: (list: BilibiliListItem[]) => void;
  removeFromPlaylist: (id: number) => void;
  clearPlaylist: () => void;
  togglePlaylistOpen: () => void;
  setPlaylistOpen: (open: boolean) => void;
  closePlaylist: () => void;
  toggleEpisodesOpen: () => void;
  setEpisodesOpen: (open: boolean) => void;
  closePanels: () => void;
  closePlayer: () => void;
  toggleExpand: () => void;
  toggleDanmakuOpen: () => void;
  playNext: () => void;
  playPrev: () => void;
}

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set, get) => ({
      currentVideo: null,
      videoUrl: null,
      isPlaying: false,
      playlist: [],
      isPlaylistOpen: false,
      isEpisodesOpen: false,
      isExpanded: false,
      isDanmakuOpen: true,

      setCurrentVideo: (video) =>
        set({ currentVideo: video, isPlaying: !!video }), // Keep old videoUrl

      setVideoUrl: (url) => set({ videoUrl: url }),

      setIsPlaying: (playing) => set({ isPlaying: playing }),

      togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),

      setPlaylist: (list) => set({ playlist: list }),

      addToPlaylist: (video) =>
        set((state) => {
          // 避免重复添加，只入队不自动播放
          const isExist = state.playlist.some((v) => v.id === video.id);
          if (isExist) {
            return { isPlaylistOpen: true };
          }
          return {
            playlist: [...state.playlist, video],
            isPlaylistOpen: true,
          };
        }),

      addListToPlaylist: (list) =>
        set((state) => {
          // 过滤掉已经在播放列表中的视频，只入队不自动播放
          const newVideos = list.filter(
            (video) => !state.playlist.some((v) => v.id === video.id),
          );
          return {
            playlist: newVideos.length
              ? [...state.playlist, ...newVideos]
              : state.playlist,
            isPlaylistOpen: true,
          };
        }),

      removeFromPlaylist: (id) =>
        set((state) => {
          const newPlaylist = state.playlist.filter((v) => v.id !== id);

          // 如果列表空了，清空所有状态
          if (newPlaylist.length === 0) {
            return {
              playlist: [],
              currentVideo: null,
              isPlaying: false,
              isExpanded: false,
              isPlaylistOpen: false,
              isEpisodesOpen: false,
              videoUrl: null,
            };
          }

          // 如果删除的是当前播放的视频，自动切到第一个
          if (state.currentVideo && state.currentVideo.id === id) {
            const removedIndex = state.playlist.findIndex((v) => v.id === id);
            const nextIndex = Math.min(removedIndex, newPlaylist.length - 1);

            return {
              playlist: newPlaylist,
              currentVideo: newPlaylist[nextIndex] ?? null,
              isPlaying: true,
            };
          }

          return {
            playlist: newPlaylist,
          };
        }),

      clearPlaylist: () =>
        set({
          playlist: [],
          currentVideo: null,
          isPlaying: false,
          isExpanded: false,
          isPlaylistOpen: false,
          isEpisodesOpen: false,
          videoUrl: null,
        }),

      togglePlaylistOpen: () =>
        set((state) => ({
          isPlaylistOpen: !state.isPlaylistOpen,
        })),

      setPlaylistOpen: (open) => set({ isPlaylistOpen: open }),

      // 只关闭列表面板，播放器始终保持播放页
      closePlaylist: () => set({ isPlaylistOpen: false }),

      toggleEpisodesOpen: () =>
        set((state) => ({
          isEpisodesOpen: !state.isEpisodesOpen,
        })),

      setEpisodesOpen: (open) => set({ isEpisodesOpen: open }),

      // 收起所有覆盖在页面上的面板（播放列表 + 选集），不影响当前播放
      closePanels: () =>
        set({ isPlaylistOpen: false, isEpisodesOpen: false }),

      // 完全停止播放并收起面板；播放列表内容保留，直到用户主动清空
      closePlayer: () =>
        set({
          currentVideo: null,
          isPlaying: false,
          videoUrl: null,
          isPlaylistOpen: false,
          isEpisodesOpen: false,
          isExpanded: false,
        }),

      toggleExpand: () =>
        set((state) => ({
          isExpanded: !state.isExpanded,
        })),

      toggleDanmakuOpen: () =>
        set((state) => ({
          isDanmakuOpen: !state.isDanmakuOpen,
        })),

      playNext: () => {
        const { currentVideo, playlist } = get();
        if (!currentVideo || playlist.length === 0) return;

        // 如果当前视频有分P，优先播放下一P
        if (currentVideo.pages && currentVideo.pages.length > 1) {
          const currentCidIndex = currentVideo.pages.findIndex(
            (p) => p.cid === currentVideo.cid,
          );
          if (
            currentCidIndex > -1 &&
            currentCidIndex < currentVideo.pages.length - 1
          ) {
            const nextP = currentVideo.pages[currentCidIndex + 1];
            set({
              currentVideo: {
                ...currentVideo,
                cid: nextP.cid,
                progress: 0,
                ...(nextP.bvid ? { bvid: nextP.bvid } : {}),
                ...(nextP.ep_id ? { bangumi_ep_id: nextP.ep_id } : {}),
              },
              isPlaying: true,
            });
            return;
          }
        }

        // 否则播放播放列表中的下一个视频
        const currentIndex = playlist.findIndex(
          (v) => v.id === currentVideo.id,
        );
        if (currentIndex < playlist.length - 1) {
          set({
            currentVideo: playlist[currentIndex + 1],
            isPlaying: true,
          });
        }
      },

      replacePlaylistAndPlay: (list) =>
        set({
          playlist: list,
          currentVideo: list.length > 0 ? list[0] : null,
          isPlaying: list.length > 0,
          isExpanded: true, // 自动展开播放器以显示视频
        }),

      playPrev: () => {
        const { currentVideo, playlist } = get();
        if (!currentVideo || playlist.length === 0) return;

        // 如果当前视频有分P，优先播放上一P
        if (currentVideo.pages && currentVideo.pages.length > 1) {
          const currentCidIndex = currentVideo.pages.findIndex(
            (p) => p.cid === currentVideo.cid,
          );
          if (currentCidIndex > 0) {
            const prevP = currentVideo.pages[currentCidIndex - 1];
            set({
              currentVideo: {
                ...currentVideo,
                cid: prevP.cid,
                progress: 0,
                ...(prevP.bvid ? { bvid: prevP.bvid } : {}),
                ...(prevP.ep_id ? { bangumi_ep_id: prevP.ep_id } : {}),
              },
              isPlaying: true,
            });
            return;
          }
        }

        // 否则播放播放列表中的上一个视频
        const currentIndex = playlist.findIndex(
          (v) => v.id === currentVideo.id,
        );
        if (currentIndex > 0) {
          set({
            currentVideo: playlist[currentIndex - 1],
            isPlaying: true,
            // videoUrl: null, // Keep old videoUrl
          });
        }
      },
    }),
    {
      name: "bilibili-player-storage", // local storage key
      storage: createJSONStorage(() => localStorage), // use local storage
      version: 2,
      // 播放列表和当前视频只在本次会话有效，重启/重新打开面板后不应残留
      partialize: (state) => ({
        isDanmakuOpen: state.isDanmakuOpen,
      }),
      migrate: () => ({ isDanmakuOpen: true } as Partial<PlayerState>),
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<PlayerState>),
        playlist: [],
        currentVideo: null,
        videoUrl: null,
        isPlaying: false,
        isPlaylistOpen: false,
        isEpisodesOpen: false,
        isExpanded: false,
      }),
    },
  ),
);
