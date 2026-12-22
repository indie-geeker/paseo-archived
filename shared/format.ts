export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = unitIndex === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export function formatRelativeTime(iso: string | null | undefined, locale = "en"): string {
  if (!iso) return locale.startsWith("zh") ? "未知" : "Unknown";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);
  const isZh = locale.startsWith("zh");

  if (mins < 1) return isZh ? "刚刚" : "Just now";
  if (mins < 60) return isZh ? `${mins} 分钟前` : `${mins}m ago`;
  if (hours < 24) return isZh ? `${hours} 小时前` : `${hours}h ago`;
  if (days < 30) return isZh ? `${days} 天前` : `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return isZh ? `${months} 个月前` : `${months}mo ago`;
  const years = Math.floor(days / 365);
  return isZh ? `${years} 年前` : `${years}y ago`;
}

export function shortenHomePath(rawPath: string): string {
  const match = rawPath.match(/^\/(?:Users|home)\/[^/]+(\/.*)?$/);
  if (!match) return rawPath;
  return `~${match[1] ?? ""}`;
}

export function truncateText(text: string, maxLen = 120): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1)}…`;
}
