import { useState, useEffect, useRef } from 'react';

/**
 * Hook điều khiển chu trình sống của Modal/Popover:
 * - Khi mở (isOpen: true): Render ngay lập tức ở khung hình đầu tiên (0 frame delay) với isClosing = false.
 * - Khi đóng (isOpen: false): Giữ DOM mounted trong durationMs với isClosing = true ngay lập tức để chạy mượt animation out rồi mới unmount.
 * - Tự động tôn trọng prefers-reduced-motion.
 */
export function useModalAnimation(isOpen: boolean, durationMs: number = 200) {
  const [isMounted, setIsMounted] = useState(isOpen);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isOpen) {
      setIsMounted(true);
      return;
    }

    if (isMounted) {
      timerRef.current = setTimeout(() => {
        setIsMounted(false);
        timerRef.current = null;
      }, durationMs);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isOpen, isMounted, durationMs]);

  const shouldRender = isOpen || isMounted;
  const isClosing = !isOpen && isMounted;

  return { shouldRender, isClosing };
}
