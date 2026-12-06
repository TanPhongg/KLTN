"use client";

import Image from "next/image";
import { useState } from "react";

const fallbackByTitle: Record<string, string> = {
  "Phố Nửa Đêm":
    "https://images.unsplash.com/photo-1514565131-fce0801e5785?auto=format&fit=crop&w=900&h=1350&q=88",
};

export function PosterArtwork({
  src,
  title,
  alt = "",
  priority = false,
  sizes,
}: {
  src: string;
  title: string;
  alt?: string;
  priority?: boolean;
  sizes: string;
}) {
  const initialSrc = src?.trim() || fallbackByTitle[title] || "";
  const [currentSrc, setCurrentSrc] = useState(initialSrc);
  const [failed, setFailed] = useState(false);

  if (!currentSrc || failed) {
    return (
      <span className="poster-artwork-fallback" role="img" aria-label={alt || `Poster ${title}`}>
        <span aria-hidden="true">CW</span>
        <strong>{title}</strong>
      </span>
    );
  }

  const isLocal = currentSrc.startsWith("/");

  return (
    <Image
      className="poster-artwork-image is-cover"
      src={currentSrc}
      alt={alt || title}
      fill
      sizes={sizes}
      priority={priority}
      unoptimized={isLocal}
      style={{ objectFit: "cover", objectPosition: "center top" }}
      onError={() => {
        const backup = fallbackByTitle[title];
        if (backup && currentSrc !== backup) {
          setCurrentSrc(backup);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}