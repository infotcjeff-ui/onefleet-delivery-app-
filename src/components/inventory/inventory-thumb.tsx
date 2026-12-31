"use client";

import { ImageIcon } from "lucide-react";
import { useResolvedInventoryImage } from "@/lib/console/inventory";

export function InventoryThumb({ image, name }: { image?: string; name: string }) {
  const src = useResolvedInventoryImage(image);
  if (!src) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: 34,
          height: 34,
          flex: "0 0 34px",
          borderRadius: 8,
          border: "1px solid #e2e8f0",
          background: "#f8fafc",
          color: "#94a3b8",
          display: "grid",
          placeItems: "center",
        }}
      >
        <ImageIcon size={15} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      style={{
        width: 34,
        height: 34,
        flex: "0 0 34px",
        borderRadius: 8,
        border: "1px solid #e2e8f0",
        background: "#ffffff",
        objectFit: "cover",
        display: "block",
      }}
    />
  );
}
