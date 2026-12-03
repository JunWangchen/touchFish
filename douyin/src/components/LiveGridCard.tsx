interface LiveGridCardProps {
  aweme: any;
  onClick: () => void;
}

const looksLikeLiveRoom = (value: any) =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value.owner ||
        value.web_rid ||
        value.status != null ||
        value.stream_url ||
        value.id_str ||
        value.title),
  );

const parseLiveRoomRaw = (aweme: any) => {
  const candidates = [
    aweme?.liveRoom,
    aweme?.live_room,
    aweme?.cellRoom,
    aweme?.cell_room,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let parsed: any = candidate;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        continue;
      }
    }
    if (parsed && typeof parsed === "object") {
      const rawdata = (parsed as any).rawdata;
      if (rawdata) {
        try {
          parsed = typeof rawdata === "string" ? JSON.parse(rawdata) : rawdata;
        } catch {
          continue;
        }
      }
      if (looksLikeLiveRoom(parsed)) return parsed;
    }
  }
  return null;
};

export const parseLiveRoom = (aweme: any) => {
  if (aweme?.liveRoom) return aweme.liveRoom;
  if (aweme?.aweme_type === 101) return parseLiveRoomRaw(aweme) || {};
  return parseLiveRoomRaw(aweme);
};

const formatCount = (count: number) => {
  if (!count) return "直播中";
  return count >= 10_000 ? `${(count / 10_000).toFixed(1)}万` : String(count);
};

export default function LiveGridCard({ aweme, onClick }: LiveGridCardProps) {
  const room = parseLiveRoom(aweme);
  const owner = room?.owner || aweme?.author;
  const cover =
    room?.cover?.url_list?.[0] || owner?.avatar_thumb?.url_list?.[0] || "";

  return (
    <button type="button" className="live-grid-card" onClick={onClick}>
      <div className="live-grid-cover-wrap">
        {cover ? <img src={cover} alt="" className="live-grid-cover" referrerPolicy="no-referrer" /> : null}
        <span className="live-grid-badge">直播</span>
        <span className="live-grid-viewers">{formatCount(room?.user_count)}</span>
      </div>
      <strong>{room?.title || owner?.nickname || "抖音直播"}</strong>
      <span>@{owner?.nickname || "主播"}</span>
    </button>
  );
}
