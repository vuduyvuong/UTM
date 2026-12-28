import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface DragOffset {
  x: number;
  y: number;
}

/**
 * Reusable pointer-drag hook for floating map overlay cards.
 * - Clamps movement strictly inside the parent container (`margin` px inset)
 * - Suppresses accidental header click/collapse when the pointer actually dragged (>4px)
 * - Stops pointerdown propagation so OrbitControls behind the panel never rotates
 */
export function useDraggableOffset(margin = 8) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<DragOffset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const offsetRef = useRef<DragOffset>({ x: 0, y: 0 });
  const didDragRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const resetOffset = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();

      const el = panelRef.current;
      const parent = el?.offsetParent as HTMLElement | null;
      if (!el || !parent) return;

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startOffset = offsetRef.current;
      const elRect = el.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();

      // Compute allowed offset delta range relative to the current rendered position
      const minDeltaX = parentRect.left + margin - elRect.left;
      const maxDeltaX = parentRect.right - margin - elRect.right;
      const minDeltaY = parentRect.top + margin - elRect.top;
      const maxDeltaY = parentRect.bottom - margin - elRect.bottom;

      didDragRef.current = false;

      const handleMove = (ev: PointerEvent) => {
        const rawDx = ev.clientX - startClientX;
        const rawDy = ev.clientY - startClientY;
        if (!didDragRef.current && Math.hypot(rawDx, rawDy) > 4) {
          didDragRef.current = true;
          setIsDragging(true);
        }
        if (!didDragRef.current) return;

        const clampedDx =
          minDeltaX <= maxDeltaX ? Math.min(maxDeltaX, Math.max(minDeltaX, rawDx)) : 0;
        const clampedDy =
          minDeltaY <= maxDeltaY ? Math.min(maxDeltaY, Math.max(minDeltaY, rawDy)) : 0;

        setOffset({
          x: Math.round(startOffset.x + clampedDx),
          y: Math.round(startOffset.y + clampedDy),
        });
      };

      const finish = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        cleanupRef.current = null;
        setIsDragging(false);
      };

      cleanupRef.current?.();
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      cleanupRef.current = finish;
    },
    [margin]
  );

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (didDragRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didDragRef.current = false;
    }
  }, []);

  return {
    panelRef,
    offset,
    isDragging,
    resetOffset,
    dragStyle: {
      transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
    } as React.CSSProperties,
    dragHandleProps: {
      onPointerDown,
      onClickCapture,
    },
  };
}
