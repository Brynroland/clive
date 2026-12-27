import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface CleanFeedModalProps {
  sourceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onClose: () => void;
}

export function CleanFeedModal({ sourceCanvasRef, onClose }: CleanFeedModalProps) {
  const mirrorRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const src = sourceCanvasRef.current;
      const dst = mirrorRef.current;
      if (src && dst) {
        if (dst.width !== src.width || dst.height !== src.height) {
          dst.width = src.width;
          dst.height = src.height;
        }
        const ctx = dst.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(src, 0, 0, dst.width, dst.height);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [sourceCanvasRef]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Clean Program Feed Output"
      className="fixed inset-0 z-50 bg-black flex items-center justify-center p-0"
    >
      <canvas
        ref={mirrorRef}
        width={1920}
        height={1080}
        className="w-full h-full max-w-full max-h-full object-contain"
      />
      <button
        type="button"
        onClick={onClose}
        className="fixed top-4 right-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-black/70 hover:bg-black/90 border border-white/15 text-slate-200 text-[12px] font-medium opacity-70 hover:opacity-100 transition-opacity"
      >
        <X className="w-3.5 h-3.5" />
        <span>Exit Clean Feed (Esc)</span>
      </button>
    </div>
  );
}
