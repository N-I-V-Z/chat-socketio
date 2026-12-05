import { useEffect, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  FileText,
  Film,
  Image as ImageIcon,
} from "lucide-react";
import { getAttachmentTicket } from "../api";

function AttachmentCard({ attachment }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(false);
  const videoRef = useRef(null);
  const cardRef = useRef(null);
  const [isNearViewport, setIsNearViewport] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  const imageFailedRef = useRef(false);
  const retryTicksRef = useRef(0);
  const playbackPositionRef = useRef(null);
  const isImage = attachment.contentType.startsWith("image/");
  const isVideo = attachment.contentType === "video/mp4";

  useEffect(() => {
    if (
      isNearViewport ||
      (!isImage && !isVideo) ||
      typeof IntersectionObserver === "undefined"
    )
      return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    if (cardRef.current) observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [isNearViewport, isImage, isVideo]);

  useEffect(() => {
    if ((!isImage && !isVideo) || !isNearViewport) return undefined;
    let active = true;
    const load = async () => {
      try {
        const next = await getAttachmentTicket(attachment.attachmentId);
        if (active) {
          if (isVideo && videoRef.current)
            playbackPositionRef.current = {
              time: videoRef.current.currentTime,
              playing: !videoRef.current.paused,
            };
          setUrl(`${next}&preview=1`);
          setError(false);
        }
      } catch {
        if (active) {
          imageFailedRef.current = true;
          setError(true);
        }
      }
    };
    void load();
    const timer = setInterval(
      () => {
        if (isVideo) {
          void load();
          return;
        }
        if (!imageFailedRef.current) return;
        retryTicksRef.current += 1;
        if (retryTicksRef.current <= 4 || retryTicksRef.current % 6 === 0)
          void load();
      },
      isVideo ? 8 * 60_000 : 5000,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [attachment.attachmentId, isImage, isVideo, isNearViewport]);

  const download = async () => {
    try {
      const next = await getAttachmentTicket(attachment.attachmentId);
      const link = document.createElement("a");
      link.href = next;
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setError(true);
    }
  };

  const Icon = isImage
    ? ImageIcon
    : isVideo
      ? Film
      : attachment.contentType === "application/pdf"
        ? FileText
        : FileArchive;
  return (
    <div
      ref={cardRef}
      className="min-w-0 overflow-hidden rounded-xl border border-white/15 bg-black/20 text-white"
    >
      {isImage && url && (
        <img
          src={url}
          alt={attachment.originalName}
          loading="lazy"
          className="max-h-64 w-full object-contain"
          onLoad={() => {
            imageFailedRef.current = false;
            retryTicksRef.current = 0;
          }}
          onError={() => {
            imageFailedRef.current = true;
            setError(true);
          }}
        />
      )}
      {isVideo && url && (
        <video
          ref={videoRef}
          src={url}
          controls
          preload="metadata"
          className="max-h-72 w-full"
          onLoadedMetadata={() => {
            const position = playbackPositionRef.current;
            if (!position || !videoRef.current) return;
            videoRef.current.currentTime = position.time;
            if (position.playing) void videoRef.current.play().catch(() => {});
            playbackPositionRef.current = null;
          }}
          onError={() => setError(true)}
        />
      )}
      <div className="flex items-center gap-2 p-2 text-xs">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span
          className="min-w-0 flex-1 truncate"
          title={attachment.originalName}
        >
          {attachment.originalName}
        </span>
        <span className="shrink-0 opacity-70">
          {(Number(attachment.sizeBytes) / 1024 / 1024).toFixed(1)} MB
        </span>
        <button
          type="button"
          onClick={download}
          className="rounded p-1 hover:bg-white/10"
          aria-label={`Tải ${attachment.originalName}`}
        >
          <Download className="size-4" />
        </button>
      </div>
      {error && (
        <p className="px-2 pb-2 text-xs text-red-200">
          Không thể xem trước. Bạn có thể thử tải file.
        </p>
      )}
    </div>
  );
}

export default AttachmentCard;
