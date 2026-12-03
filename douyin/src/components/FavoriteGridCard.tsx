import { HeartFilled, HeartOutlined } from "@ant-design/icons";
import { parseLiveRoom } from "./LiveGridCard";

interface FavoriteGridCardProps {
  aweme: any;
  onClick: () => void;
  liked?: boolean;
}

export default function FavoriteGridCard({ aweme, onClick, liked = false }: FavoriteGridCardProps) {
  const { desc, video, statistics } = aweme;
  const room = parseLiveRoom(aweme);
  const owner = room?.owner || aweme?.author;
  const coverUrl =
    room?.cover?.url_list?.[0] ||
    video?.cover?.url_list?.[0] ||
    owner?.avatar_thumb?.url_list?.[0] ||
    "";
  const title = room?.title || desc || "无描述";

  const formatCount = (count: number) => {
    if (!count) return "0";
    if (count > 10000) {
      return (count / 10000).toFixed(1) + "w";
    }
    return count.toString();
  };

  return (
    <div className="dy-grid-card" onClick={onClick}>
      {room ? <span className="live-grid-badge">直播</span> : null}
      {coverUrl ? (
        <img
          src={coverUrl}
          alt="封面"
          className="grid-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      ) : null}
      <div className="grid-info-bar">
        <div className="grid-title">{title}</div>
        <div className="grid-stats">
          {liked ? (
            <HeartFilled style={{ color: "#fe2c55" }} />
          ) : (
            <HeartOutlined />
          )}
          <span>{formatCount(statistics?.digg_count)}</span>
        </div>
      </div>
    </div>
  );
}
