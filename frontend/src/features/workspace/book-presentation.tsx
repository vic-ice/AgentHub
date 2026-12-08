import { useState } from "react";
import { BookOpen } from "lucide-react";

export const READING_LABELS: Record<string, string> = {
  want_to_read: "想读",
  reading: "在读",
  read: "已读",
  dropped: "弃读",
};
export const EVALUATION_LABELS: Record<string, string> = {
  liked: "喜欢",
  neutral: "一般",
  disliked: "不喜欢",
  not_interested: "不感兴趣",
};

export function BookCover({
  title,
  url,
  className = "",
}: {
  title: string;
  url?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <div className={`book-cover ${className}`}>
      {url && failedUrl !== url ? (
        <img
          src={url}
          alt={`${title}封面`}
          loading="lazy"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <div className="book-cover-fallback">
          <BookOpen size={22} strokeWidth={1.4} />
          <span>{title}</span>
        </div>
      )}
    </div>
  );
}

export function ReadingBadge({ status }: { status: string }) {
  return (
    <span className={`reading-badge reading-${status}`}>
      {READING_LABELS[status] ?? status}
    </span>
  );
}

export function navigateToBook(bookId?: string, title?: string) {
  window.dispatchEvent(
    new CustomEvent("agenthub:navigate", {
      detail: { view: "bookshelf", bookId, title },
    }),
  );
}
