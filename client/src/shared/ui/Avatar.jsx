import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "../api/client";

function Avatar({ user, className = "" }) {
  const elementRef = useRef(null);
  const [isNearViewport, setIsNearViewport] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  const fileId = user?.avatarFileId;
  const userId = user?.userId;
  useEffect(() => {
    if (
      isNearViewport ||
      !fileId ||
      !userId ||
      typeof IntersectionObserver === "undefined"
    ) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(elementRef.current);
    return () => observer.disconnect();
  }, [isNearViewport, fileId, userId]);
  const { data: imageBlob } = useQuery({
    queryKey: ["avatar", userId, fileId],
    queryFn: async () => {
      const response = await api.get(`/api/v1/users/${userId}/avatar`, {
        params: { v: `${fileId}-thumbnail-v1` },
        responseType: "blob",
      });
      return response.data;
    },
    enabled: Boolean(fileId && userId && isNearViewport),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: (failureCount, error) =>
      failureCount < (error.response?.status === 503 ? 3 : 1),
    retryDelay: (_attempt, error) =>
      error.response?.status === 503 ? 2000 : 1000,
  });
  const [imageUrl, setImageUrl] = useState(null);

  useEffect(() => {
    if (!imageBlob) {
      setImageUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(imageBlob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageBlob]);

  return (
    <span
      ref={elementRef}
      aria-hidden="true"
      className={`grid shrink-0 place-items-center overflow-hidden ${className}`}
    >
      {imageUrl ? (
        <img src={imageUrl} alt="" className="size-full object-cover" />
      ) : (
        user?.userName?.slice(0, 1)?.toLocaleUpperCase() || "?"
      )}
    </span>
  );
}

export default Avatar;
