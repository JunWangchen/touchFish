/*
 * @Description: B站搜索抽屉
 */
import {
  Drawer,
  Button,
  Input,
  Form,
  List,
  Empty,
  Divider,
  Card,
  Tag,
  Space,
} from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { motion } from "framer-motion";
import { useState, useCallback } from "react";
import type {
  BilibiliSearchVideoItem,
  BilibiliOwner,
  BilibiliSearchUserItem,
  BilibiliBangumiSearchItem,
  BilibiliListItem,
} from "../types/bilibili";
import useBilibiliAction from "../hooks/useBilibiliAction";
import { usePlayerStore } from "../store/player";
import VideoCard from "./VideoCard";
import BangumiCard from "./BangumiCard";

interface SearchDrawerProps {
  open: boolean;
  onClose: () => void;
  onGetPlayUrl?: (bvid: string, cid: number) => Promise<any>;
  onGetLivePlayUrl?: (roomId: number) => Promise<any>;
  onGetDanmaku?: (cid: number) => Promise<any>;
  onUserClick?: (owner: BilibiliOwner) => void;
}

// 格式化数字
const formatCount = (count: number): string => {
  if (count >= 10000) {
    return (count / 10000).toFixed(1) + "万";
  }
  return count.toString();
};

const SearchDrawer: React.FC<SearchDrawerProps> = ({
  open,
  onClose,
  onGetPlayUrl,
  onGetLivePlayUrl,
  onGetDanmaku,
  onUserClick,
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<BilibiliSearchVideoItem[]>(
    []
  );
  const [userResult, setUserResult] = useState<BilibiliSearchUserItem | null>(
    null
  );
  const [bangumiResults, setBangumiResults] = useState<
    BilibiliBangumiSearchItem[]
  >([]);
  const { searchBilibili, searchMediaFt, addToWatchLater } =
    useBilibiliAction();
  const { addToPlaylist, setCurrentVideo, setPlaylistOpen } = usePlayerStore();

  const handleSearch = useCallback(
    async ({ keyword }: { keyword: string }) => {
      const trimmed = keyword?.trim();
      if (!trimmed) {
        return;
      }
      setSearchResults([]);
      setUserResult(null);
      setBangumiResults([]);
      setLoading(true);
      try {
        const result = await searchBilibili(trimmed);
        if (result.code === 0 && result.data?.result) {
          // 提取用户结果
          const userRes = result.data.result.find(
            (item) => item.result_type === "bili_user"
          );
          if (
            userRes?.data &&
            Array.isArray(userRes.data) &&
            userRes.data.length > 0
          ) {
            setUserResult(userRes.data[0] as BilibiliSearchUserItem);
          }

          // 提取视频结果
          const videoRes = result.data.result.find(
            (item) => item.result_type === "video"
          );
          if (videoRes?.data && Array.isArray(videoRes.data)) {
            setSearchResults(videoRes.data as BilibiliSearchVideoItem[]);
          }
        }

        // 番剧 + 影视：聚合接口常常只给 media_bangumi，真人剧需要单独补 media_ft
        const bangumiList: BilibiliBangumiSearchItem[] = [];
        if (result.code === 0 && result.data?.result) {
          const bangumiRes = result.data.result.find(
            (item) => item.result_type === "media_bangumi"
          );
          if (bangumiRes?.data && Array.isArray(bangumiRes.data)) {
            bangumiList.push(
              ...(bangumiRes.data as BilibiliBangumiSearchItem[])
            );
          }
          const ftRes = result.data.result.find(
            (item) => item.result_type === "media_ft"
          );
          if (ftRes?.data && Array.isArray(ftRes.data)) {
            bangumiList.push(...(ftRes.data as BilibiliBangumiSearchItem[]));
          }
        }

        try {
          const ftResult = await searchMediaFt(trimmed);
          const ftData = ftResult?.data?.result;
          if (ftResult?.code === 0 && Array.isArray(ftData)) {
            bangumiList.push(...(ftData as BilibiliBangumiSearchItem[]));
          }
        } catch (error) {
          console.error("影视搜索失败:", error);
        }

        // 按 season/media 去重，避免番剧与影视重复展示
        const seen = new Set<string | number>();
        setBangumiResults(
          bangumiList.filter((item) => {
            const key = item.season_id || item.media_id || item.title;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
        );
      } catch (error) {
        console.error("Search failed:", error);
      } finally {
        setLoading(false);
      }
    },
    [searchBilibili, searchMediaFt]
  );

  const closeFunc = useCallback(() => {
    onClose();
    form.resetFields();
    setSearchResults([]);
    setUserResult(null);
    setBangumiResults([]);
    setLoading(false);
  }, [form, onClose]);

  // 搜索结果点击播放：加入播放列表、开始播放并关闭搜索页
  const handlePlayFromSearch = useCallback(
    (video: BilibiliListItem) => {
      addToPlaylist(video);
      setCurrentVideo(video);
      // 搜索起播不自动弹出列表，直接进入播放页
      setPlaylistOpen(false);
      closeFunc();
    },
    [addToPlaylist, setCurrentVideo, setPlaylistOpen, closeFunc]
  );

  // 将搜索结果转换为 VideoCard 需要的格式
  const convertToListItem = (item: BilibiliSearchVideoItem) => {
    // 解析时长字符串 "27:56" -> 秒数
    const durationParts = item.duration.split(":").map(Number);
    let durationSeconds = 0;
    if (durationParts.length === 2) {
      durationSeconds = durationParts[0] * 60 + durationParts[1];
    } else if (durationParts.length === 3) {
      durationSeconds =
        durationParts[0] * 3600 + durationParts[1] * 60 + durationParts[2];
    }

    return {
      id: item.id,
      bvid: item.bvid,
      cid: 0, // 搜索结果没有 cid，需要后续获取
      uri: item.arcurl,
      pic: item.pic.startsWith("//") ? `https:${item.pic}` : item.pic,
      title: item.title.replace(/<[^>]+>/g, ""), // 移除 HTML 标签（高亮标签）
      duration: durationSeconds,
      pubdate: item.pubdate,
      owner: {
        mid: item.mid,
        name: item.author,
        face: item.upic.startsWith("//") ? `https:${item.upic}` : item.upic,
      },
      stat: {
        view: item.play,
        like: item.like,
        danmaku: item.danmaku,
      },
      is_followed: 0,
    };
  };

  // 将番剧/影视搜索结果转换为 BangumiCard 需要的格式
  const convertBangumiToListItem = (item: BilibiliBangumiSearchItem) => {
    const seasonId = item.season_id || item.media_id || 0;
    const raw = item as BilibiliBangumiSearchItem & {
      cover?: string;
      season_type_name?: string;
    };
    const pic = item.pic || raw.cover || "";
    return {
      id: seasonId,
      bvid: "",
      cid: 0,
      uri: `https://www.bilibili.com/bangumi/play/ss${seasonId}`,
      pic: pic.startsWith("//") ? `https:${pic}` : pic,
      title: item.title.replace(/<[^>]+>/g, ""),
      duration: 0,
      pubdate: 0,
      owner: { mid: 0, name: item.styles || "番剧", face: "" },
      stat: { view: 0, like: 0, danmaku: 0 },
      is_followed: 0,
      pub_time:
        raw.season_type_name ||
        (item.ep_count ? `共 ${item.ep_count} 话` : "番剧"),
      is_bangumi: true,
      bangumi_season_id: seasonId,
    };
  };

  const handleUserCardClick = () => {
    if (userResult && onUserClick) {
      onUserClick({
        mid: userResult.mid,
        name: userResult.uname,
        face: userResult.upic.startsWith("//")
          ? `https:${userResult.upic}`
          : userResult.upic,
      });
    }
  };

  return (
    <Drawer
      getContainer={false}
      title="B站搜索"
      placement="bottom"
      height={
        searchResults.length > 0 || bangumiResults.length > 0 || userResult
          ? "90vh"
          : "auto"
      }
      open={open}
      onClose={closeFunc}
      destroyOnHidden
      styles={{
        wrapper: {
          borderTopLeftRadius: "10px",
          borderTopRightRadius: "10px",
          overflow: "hidden",
        },
        body: {
          padding: "5px",
          paddingTop: "20px",
          overflowY: "auto",
        },
      }}
    >
      <Form form={form} layout="vertical" onFinish={handleSearch}>
        <Form.Item
          name="keyword"
          rules={[{ required: true, message: "请输入搜索关键词" }]}
        >
          <Input.Search
            variant="filled"
            placeholder="请输入搜索关键词"
            enterButton={
              <Button icon={<SearchOutlined />} type="primary">
                搜索
              </Button>
            }
            onSearch={() => form.submit()}
            loading={loading}
          />
        </Form.Item>
      </Form>
      <Divider>搜索结果</Divider>
      {loading ? (
        <div style={{ textAlign: "center", padding: "20px" }}>加载中...</div>
      ) : searchResults.length > 0 || bangumiResults.length > 0 || userResult ? (
        <>
          {/* 用户搜索结果卡片 */}
          {userResult && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              style={{ marginBottom: 12 }}
            >
              <Card size="small" styles={{ body: { padding: 12 } }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    marginBottom: 10,
                  }}
                >
                  <img
                    src={
                      userResult.upic.startsWith("//")
                        ? `https:${userResult.upic}`
                        : userResult.upic
                    }
                    alt={userResult.uname}
                    referrerPolicy="no-referrer"
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: "50%",
                      objectFit: "cover",
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Space>
                        <span
                          onClick={handleUserCardClick}
                          style={{
                            fontSize: 16,
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          {userResult.uname}
                        </span>
                        <Tag style={{ margin: 0, fontSize: 11 }}>
                          LV{userResult.level}
                        </Tag>
                      </Space>
                      {/* 暂时放置关注按钮占位，或者可以显示跳转/查看详情 */}
                      <Button
                        color="default"
                        variant="filled"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUserCardClick();
                        }}
                      >
                        查看
                      </Button>
                    </div>
                    {userResult.official_verify?.desc && (
                      <div
                        style={{
                          fontSize: 12,
                          color: "#00a1d6",
                          marginTop: 2,
                        }}
                      >
                        {userResult.official_verify.desc}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: 13,
                    color: "var(--vscode-descriptionForeground)",
                    lineHeight: 1.5,
                    marginBottom: 10,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {userResult.usign}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-around",
                    borderTop: "1px solid var(--vscode-widget-border)",
                    paddingTop: 12,
                    marginTop: 4,
                  }}
                >
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>
                      {formatCount(userResult.fans)}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--vscode-descriptionForeground)",
                      }}
                    >
                      粉丝
                    </div>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>
                      {userResult.videos}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--vscode-descriptionForeground)",
                      }}
                    >
                      视频
                    </div>
                  </div>
                  {/* 搜索接口如果没有获赞数，可以隐藏或者显示为 - */}
                  {/* 注意：搜索结果user字段可能不包含like数 */}
                </div>
              </Card>
            </motion.div>
          )}

          {bangumiResults.length > 0 && (
            <>
              <Divider orientation="left" plain>
                番剧 / 影视
              </Divider>
              <List
                dataSource={bangumiResults}
                renderItem={(item) => (
                  <motion.div
                    key={item.season_id || item.media_id || item.title}
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.4 }}
                    style={{ marginBottom: 12 }}
                  >
                    <BangumiCard item={convertBangumiToListItem(item)} />
                  </motion.div>
                )}
              />
            </>
          )}

          <List
            dataSource={searchResults}
            renderItem={(item) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4 }}
                style={{ marginBottom: 12 }}
              >
                <VideoCard
                  item={convertToListItem(item)}
                  onGetPlayUrl={onGetPlayUrl}
                  onGetLivePlayUrl={onGetLivePlayUrl}
                  onGetDanmaku={onGetDanmaku}
                  onAddToWatchLater={addToWatchLater}
                  onUserClick={onUserClick}
                  onPlayClick={handlePlayFromSearch}
                />
              </motion.div>
            )}
          />
        </>
      ) : (
        <Empty
          description="暂无搜索结果"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      )}
    </Drawer>
  );
};

export default SearchDrawer;
