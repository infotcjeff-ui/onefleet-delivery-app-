"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, MoreVertical, Pencil, Trash2 } from "lucide-react";

type Props = {
  itemName: string;
  deleteDisabled?: boolean;
  deleteTitle?: string;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

const MENU_WIDTH = 136;
const MENU_HEIGHT_ESTIMATE = 124;

export function InventoryRowActionsMenu({
  itemName,
  deleteDisabled = false,
  deleteTitle = "刪除",
  onView,
  onEdit,
  onDelete,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < MENU_HEIGHT_ESTIMATE + 12 && rect.top > MENU_HEIGHT_ESTIMATE + 12;
    const top = openUpward ? rect.top - MENU_HEIGHT_ESTIMATE - 6 : rect.bottom + 6;
    const left = Math.max(8, Math.min(window.innerWidth - MENU_WIDTH - 8, rect.right - MENU_WIDTH));
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onClose = () => setOpen(false);

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title="操作"
        aria-label={`${itemName} 操作選單`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          width: 30,
          height: 30,
          border: open ? "1px solid #bfdbfe" : "1px solid transparent",
          background: open ? "#eff6ff" : "transparent",
          color: open ? "#2563eb" : "#64748b",
          borderRadius: 7,
          display: "inline-grid",
          placeItems: "center",
          cursor: "pointer",
        }}
      >
        <MoreVertical size={16} />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`${itemName} 操作`}
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: MENU_WIDTH,
              zIndex: 80,
              padding: 5,
              borderRadius: 10,
              border: "1px solid #e2e8f0",
              background: "#ffffff",
              boxShadow: "0 10px 28px rgba(15, 23, 42, 0.14)",
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onView();
              }}
              style={menuItemStyle("#334155")}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "#f8fafc";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
            >
              <Eye size={14} />
              <span>檢視</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
              style={menuItemStyle("#334155")}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "#f8fafc";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
            >
              <Pencil size={14} />
              <span>編輯</span>
            </button>

            <div style={{ height: 1, background: "#f1f5f9", margin: "2px 4px" }} />

            <button
              type="button"
              role="menuitem"
              disabled={deleteDisabled}
              title={deleteTitle}
              onClick={() => {
                if (deleteDisabled) return;
                setOpen(false);
                onDelete();
              }}
              style={{
                ...menuItemStyle(deleteDisabled ? "#94a3b8" : "#dc2626"),
                cursor: deleteDisabled ? "not-allowed" : "pointer",
                opacity: deleteDisabled ? 0.6 : 1,
              }}
              onMouseEnter={(e) => {
                if (!deleteDisabled) e.currentTarget.style.background = "#fef2f2";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
            >
              <Trash2 size={14} />
              <span>刪除</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

function menuItemStyle(color: string): React.CSSProperties {
  return {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 10px",
    border: 0,
    borderRadius: 7,
    background: "transparent",
    color,
    fontSize: 13,
    fontWeight: 500,
    textAlign: "left",
    cursor: "pointer",
  };
}
