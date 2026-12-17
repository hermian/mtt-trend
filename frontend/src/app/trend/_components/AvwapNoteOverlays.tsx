"use client";

import React, { useEffect, useState } from "react";
import type { ChartDrawingResponse } from "@/lib/api";

export interface NoteScreenPos {
  x: number;
  y: number;
}

interface AvwapNoteOverlaysProps {
  notes: ChartDrawingResponse[];
  positions: Record<string, NoteScreenPos>;
  editingNoteId: string | null;
  onSetEditingNoteId: (id: string | null) => void;
  onToggleCollapse: (note: ChartDrawingResponse) => void;
  onSaveText: (note: ChartDrawingResponse, text: string) => void;
  onDelete: (id: string) => void;
}

export function AvwapNoteOverlays({
  notes,
  positions,
  editingNoteId,
  onSetEditingNoteId,
  onToggleCollapse,
  onSaveText,
  onDelete,
}: AvwapNoteOverlaysProps) {
  const [draftText, setDraftText] = useState("");

  useEffect(() => {
    if (!editingNoteId) return;
    const target = notes.find((n) => n.id === editingNoteId);
    setDraftText(target?.text || "");
  }, [editingNoteId, notes]);

  if (notes.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {notes.map((note) => {
        const pos = positions[note.id];
        if (!pos) return null;

        const isEditing = editingNoteId === note.id;

        if (note.collapsed && !isEditing) {
          return (
            <button
              key={note.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(note);
              }}
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                borderColor: note.color || "#38bdf8",
              }}
              title={note.text ? `${note.text} (클릭하여 펼치기)` : "메모 펼치기"}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-900/90 border-2 shadow-lg flex items-center justify-center text-xs hover:scale-110 transition-transform cursor-pointer"
            >
              📝
            </button>
          );
        }

        return (
          <div
            key={note.id}
            onClick={(e) => e.stopPropagation()}
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              borderColor: note.color || "#38bdf8",
            }}
            className="pointer-events-auto absolute -translate-y-full -mt-2 min-w-[160px] max-w-[260px] rounded-lg bg-gray-900/95 border shadow-xl backdrop-blur-md text-xs text-gray-100 p-2"
          >
            <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-gray-800">
              <span className="text-[10px] font-mono text-gray-400">
                {note.points[0]?.time} · {note.points[0]?.price.toLocaleString()}
              </span>
              <div className="flex items-center gap-1">
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => onSetEditingNoteId(note.id)}
                    title="메모 수정"
                    className="text-[10px] text-gray-400 hover:text-white px-1 rounded hover:bg-gray-800"
                  >
                    ✏️
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleCollapse(note)}
                  title="아이콘으로 접기"
                  className="text-[10px] text-sky-400 hover:text-sky-200 px-1 rounded hover:bg-gray-800 font-bold"
                >
                  —
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(note.id)}
                  title="메모 삭제"
                  className="text-[10px] text-gray-400 hover:text-rose-400 px-1 rounded hover:bg-gray-800"
                >
                  ✕
                </button>
              </div>
            </div>

            {isEditing ? (
              <div className="flex flex-col gap-1.5">
                <textarea
                  autoFocus
                  rows={3}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      onSaveText(note, draftText);
                    } else if (e.key === "Escape") {
                      onSetEditingNoteId(null);
                    }
                  }}
                  placeholder="메모 입력... (Ctrl/⌘+Enter 저장)"
                  className="w-full bg-gray-950/90 border border-gray-700 rounded p-1.5 text-xs text-white focus:outline-none focus:border-sky-500 resize-y"
                />
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => onSetEditingNoteId(null)}
                    className="px-2 py-0.5 rounded bg-gray-800 text-gray-300 hover:bg-gray-700 text-[11px]"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveText(note, draftText)}
                    className="px-2 py-0.5 rounded bg-sky-600 text-white hover:bg-sky-500 font-bold text-[11px]"
                  >
                    저장
                  </button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => onToggleCollapse(note)}
                title="클릭하여 아이콘으로 접기 (우측 ✏️로 수정)"
                className="whitespace-pre-wrap break-words leading-relaxed cursor-pointer hover:opacity-90"
              >
                {note.text || "(내용 없음)"}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
