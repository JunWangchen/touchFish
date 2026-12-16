/*
 * @Description: Bilibili 扩展主应用
 */

import { useEffect, useState, useRef, useCallback } from "react";
import { BilibiliLogo } from "./components/BilibiliLogo";
import {
  Divider,
  FloatButton,
  Tabs,
  TabsProps,
  Avatar,
  Button,
  Dropdown,
  Space,
  message,
} from "antd";
import { motion } from "framer-motion";
import "./style/index.less";
import {
  RedoOutlined,
  VerticalAlignTopOutlined,
  PlusOutlined,
  MinusOutlined,
  PlaySquareOutlined,
  SearchOutlined,
  LoginOutlined,
  LogoutOutlined,
  UserOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import InfiniteScroll from "react-infinite-scroll-component";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import _relativeTime from "dayjs/plugin/relativeTime";
import VideoCard from "./components/VideoCard";
import BangumiCard from "./components/BangumiCard";
import { loaderFunc } from "./utils/loader";
import { defTab, TabItem } from "./data/tabs";
import useBilibiliAction from "./hooks/useBilibiliAction";
import { usePlayerStore } from "./store/player";
import { useFavoriteTabs } from "./hooks/useFavoriteTabs";
import { vscode } from "./utils/vscode";
import { unlockSoftwareAudioOnInteraction } from "../../webview/softVideoAudio";
import { useFontSizeStore } from "./store/fontSize";
import { useUserStore } from "./store/user";
import { debounce } from "./utils";
import PlayBar from "./components/PlayBar";
import SearchDrawer from "./components/SearchDrawer";
import UserProfileDrawer from "./components/UserProfileModal";
import LoginModal from "./components/LoginModal";
import type { BilibiliOwner } from "./types/bilibili";

dayjs.locale("zh-cn");
dayjs.extend(_relativeTime);

type FloatLayout = "column" | "row" | "compact";

function App() {
  useEffect(unlockSoftwareAudioOnInteraction, []);

  const scrollableNodeRef = useRef<HTMLDivElement>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const [tabs] = useState<TabItem[]>(defTab);
  const { increase, decrease } = useFontSizeStore();

  // 搜索抽屉状态
  const [searchDrawerOpen, setSearchDrawerOpen] = useState(false);

  // 登录弹窗状态
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  // 用户主页弹窗状态
  const [userProfileOpen, setUserProfileOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<BilibiliOwner | null>(null);

  // 用户状态
  const { isLoggedIn, userInfo, login, logout } = useUserStore();

  // 业务逻辑 Hook
  const {
    list,
    total,
    copyLink,
    clearList,
    getListData,
    isFetching,
    getFavoriteFolders,
    getFavoriteDetail,
    addToWatchLater,
    delFromWatchLater,
    getPlayUrl,
    getDanmaku,
    getUserVideos,
    getUserCard,
    modifyRelation,
    getLivePlayUrl,
    liveTabsData,
  } = useBilibiliAction();

  //   const { addListToPlaylist } = usePlayerStore();
  const isPlaylistOpen = usePlayerStore((state) => state.isPlaylistOpen);
  const isEpisodesOpen = usePlayerStore((state) => state.isEpisodesOpen);
  // 只要播放列表或选集面板任意一个展开，就保留全屏阴影，点击阴影仅收起面板并继续播放
  const isPanelOpen = isPlaylistOpen || isEpisodesOpen;

  // 收藏夹 Tab 逻辑 Hook
  const {
    activeKey,
    subActiveKey,
    hasSubTabs,
    subTabItems,
    fetchData,
    refreshData,
    onSubChange,
    onChange,
  } = useFavoriteTabs({
    tabs,
    getFavoriteFolders,
    getFavoriteDetail,
    getListData,
    clearList,
    liveTabsData,
  });

  // 悬浮球布局：空间够就纵向，高度不够就横向，横向也不够就缩小
  const [floatLayout, setFloatLayout] = useState<FloatLayout>("column");
  const hasWatchlaterBall = activeKey === "watchlater" && list.length > 0;

  useEffect(() => {
    const updateLayout = () => {
      const balls = hasWatchlaterBall ? 5 : 4;
      const needed = 40 + balls * 48;
      const availableHeight = window.innerHeight - 152 - 110;
      const availableWidth = window.innerWidth - 48;
      if (availableHeight >= needed) {
        setFloatLayout("column");
      } else if (availableWidth >= needed) {
        setFloatLayout("row");
      } else {
        setFloatLayout("compact");
      }
    };
    updateLayout();
    window.addEventListener("resize", updateLayout);
    return () => window.removeEventListener("resize", updateLayout);
  }, [hasWatchlaterBall]);

  // 退出登录
  const handleLogout = useCallback(async () => {
    try {
      vscode.postMessage({ command: "BILIBILI_LOGOUT" });
      logout();
      message.success("已退出登录");
    } catch (error) {
      console.error("[App] 退出登录失败:", error);
    }
  }, [logout]);

  // 同步用户登录状态
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const { command, payload } = event.data;
      if (command === "BILIBILI_AUTH_SYNC") {
        if (payload?.isLoggedIn && payload?.userInfo) {
          login(payload.userInfo);
        } else {
          logout();
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [login, logout]);

  // 滚动位置保存与恢复
  useEffect(() => {
    const scrollableNode = scrollableNodeRef.current;
    if (!scrollableNode) return;

    const handleScroll = debounce(() => {
      vscode.postMessage({
        command: "SAVE_SCROLL_POSITION",
        payload: scrollableNode.scrollTop,
      });
    }, 500);

    const messageHandler = (ev: MessageEvent<any>) => {
      if (ev.type !== "message" || !ev.data?.command) return;
      if (ev.data.command === "RESTORE_SCROLL_POSITION") {
        if (scrollableNodeRef.current) {
          scrollableNodeRef.current.scrollTop = ev.data.payload;
        }
      }
    };

    scrollableNode.addEventListener("scroll", handleScroll);
    window.addEventListener("message", messageHandler);

    return () => {
      scrollableNode.removeEventListener("scroll", handleScroll);
      window.removeEventListener("message", messageHandler);
    };
  }, []);

  // 监听登录状态变化
  useEffect(() => {}, [isLoggedIn, userInfo]);
  useEffect(() => {
    if (list.length === 0) fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = usePlayerStore.getState();
      if (e.key === "Escape" && (state.isPlaylistOpen || state.isEpisodesOpen)) {
        state.closePanels();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className={`bilibili-app ${isPanelOpen ? "panel-open" : ""} float-${floatLayout}`}
    >
      {isPanelOpen && (
        <div
          className="bilibili-playlist-backdrop"
          onClick={() => usePlayerStore.getState().closePanels()}
        />
      )}
      {/* 顶部导航栏 */}
      <div className="bilibili-header">
        <div className="bilibili-header-left">
          <BilibiliLogo className="bilibili-logo" />
        </div>
        <div className="bilibili-header-right">
          {isLoggedIn ? (
            <Dropdown
              menu={{
                items: [
                  {
                    key: "logout",
                    icon: <LogoutOutlined />,
                    label: "退出登录",
                    onClick: handleLogout,
                  },
                ],
              }}
              placement="bottomRight"
              trigger={["hover"]}
            >
              <Space style={{ cursor: "pointer" }}>
                {userInfo?.face ? (
                  <Avatar src={userInfo.face} size="small" />
                ) : (
                  <Avatar icon={<UserOutlined />} size="small" />
                )}
                {userInfo?.uname && (
                  <span
                    style={{ fontSize: "14px", color: "var(--text-color)" }}
                  >
                    {userInfo.uname}
                  </span>
                )}
              </Space>
            </Dropdown>
          ) : (
            <Button
              type="text"
              icon={<LoginOutlined />}
              onClick={() => setLoginModalOpen(true)}
            >
              登录
            </Button>
          )}
        </div>
      </div>

      <Tabs
        className="tabs"
        items={tabs as TabsProps["items"]}
        activeKey={activeKey}
        onChange={onChange}
        centered
      />
      {hasSubTabs && (
        <Tabs
          className="tabs"
          items={subTabItems as TabsProps["items"]}
          activeKey={subActiveKey}
          onChange={onSubChange}
          centered
          style={{ top: "94px" }}
        />
      )}
      <div
        id="scrollableDiv"
        ref={scrollableNodeRef}
        className="list"
        style={{
          paddingTop: hasSubTabs ? "153px" : "105px", // 48px header + 50px tabs (+ 48px subTabs)
          height: hasSubTabs ? "calc(100vh - 153px)" : "calc(100vh - 105px)",
        }}
      >
        {isFetching && list.length === 0 ? (
          loaderFunc()
        ) : (
          <InfiniteScroll
            dataLength={list.length}
            next={fetchData}
            loader={isFetching ? loaderFunc() : null}
            endMessage={<Divider plain>没有了🤐</Divider>}
            hasMore={activeKey === "live" ? false : list.length < total}
            scrollThreshold={0.95}
            scrollableTarget="scrollableDiv"
          >
            <div className="video-grid">
              {list?.map((item) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4 }}
                >
                  {activeKey === "bangumi" ? (
                    <BangumiCard item={item} />
                  ) : (
                    <VideoCard
                      item={item}
                      onCopyLink={copyLink}
                      onAddToWatchLater={
                        activeKey !== "watchlater" ? addToWatchLater : undefined
                      }
                      onDeleteFromWatchLater={
                        activeKey === "watchlater" ? delFromWatchLater : undefined
                      }
                      onGetPlayUrl={getPlayUrl}
                      onGetLivePlayUrl={getLivePlayUrl}
                      onGetDanmaku={getDanmaku}
                      onUserClick={(owner) => {
                        setSelectedUser(owner);
                        setUserProfileOpen(true);
                      }}
                    />
                  )}
                </motion.div>
              ))}
            </div>
          </InfiniteScroll>
        )}
      </div>

      {/* 浮动按钮组 */}
      {/* 回到顶部 */}
      <FloatButton.BackTop
        className="touchfish-float-backtop"
        style={{ insetInlineEnd: 24, bottom: 24 }}
        visibilityHeight={500}
        duration={1000}
        icon={<VerticalAlignTopOutlined />}
        tooltip={{ title: "回到顶部", placement: "left" }}
        target={() => scrollableNodeRef.current || window}
      />
      <div ref={groupRef}>
        {/* 刷新 */}
        <FloatButton
          className="touchfish-float-refresh"
          style={{ insetInlineEnd: 24, bottom: 88 }}
          onClick={refreshData}
          icon={<RedoOutlined style={{ color: "#fb7299" }} />}
          tooltip={{ title: "刷新", placement: "left" }}
        />
        <FloatButton.Group
          trigger="click"
          open={groupOpen}
          onOpenChange={(open) => {
            const event = window.event as MouseEvent;
            if (event && groupRef.current?.contains(event.target as Node)) {
              setGroupOpen(open);
            }
          }}
          placement={floatLayout === "column" ? "top" : "left"}
          className={`touchfish-float-group float-${floatLayout}`}
          shape="circle"
          style={{ insetInlineEnd: 24, bottom: 152 }}
          icon={<AppstoreOutlined />}
        >
          {/* 搜索按钮 */}
          <FloatButton
            onClick={() => setSearchDrawerOpen(true)}
            icon={<SearchOutlined style={{ color: "#faad14" }} />}
            tooltip={{ title: "搜索", placement: "left" }}
          />
          {/* 播放列表按钮 */}
          <FloatButton
            type={isPlaylistOpen ? "primary" : "default"}
            onClick={() => {
              const state = usePlayerStore.getState();
              state.setPlaylistOpen(!state.isPlaylistOpen);
            }}
            icon={<UnorderedListOutlined style={{ color: "#00a1d6" }} />}
            tooltip={{ title: "播放列表", placement: "left" }}
          />
          {/* 播放待看列表前10条 */}
          {activeKey === "watchlater" && list.length > 0 && (
            <FloatButton
              onClick={() => {
                const top10 = list.slice(0, 10);
                usePlayerStore.getState().replacePlaylistAndPlay(top10);
                message.success(`已开始播放前${top10.length}条视频`);
              }}
              icon={<PlaySquareOutlined style={{ color: "#fb7299" }} />}
              tooltip={{ title: "播放前10条", placement: "left" }}
            />
          )}
          {/* 减小字体 */}
          <FloatButton
            onClick={decrease}
            icon={<MinusOutlined style={{ color: "#52c41a" }} />}
            tooltip={{ title: "减小字体", placement: "left" }}
          />
          {/* 加大字体 */}
          <FloatButton
            onClick={increase}
            icon={<PlusOutlined style={{ color: "#ff4d4f" }} />}
            tooltip={{ title: "加大字体", placement: "left" }}
          />

        </FloatButton.Group>
      </div>

      {/* 搜索抽屉 */}
      <SearchDrawer
        open={searchDrawerOpen}
        onClose={() => setSearchDrawerOpen(false)}
        onGetPlayUrl={getPlayUrl}
        onGetLivePlayUrl={getLivePlayUrl}
        onGetDanmaku={getDanmaku}
        onUserClick={(owner) => {
          setSelectedUser(owner);
          setUserProfileOpen(true);
        }}
      />

      {/* 悬浮播放条容器 */}
      <div id="playbar-container">
        <PlayBar />
      </div>

      {/* 用户主页抽屉 */}
      <UserProfileDrawer
        open={userProfileOpen}
        user={selectedUser}
        onClose={() => setUserProfileOpen(false)}
        onGetUserVideos={getUserVideos}
        onGetUserCard={getUserCard}
        onModifyRelation={modifyRelation}
        onAddToWatchLater={addToWatchLater}
        onGetPlayUrl={getPlayUrl}
        onGetLivePlayUrl={getLivePlayUrl}
        onGetDanmaku={getDanmaku}
      />

      {/* 登录弹窗 */}
      <LoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
      />
    </div>
  );
}

export default App;
