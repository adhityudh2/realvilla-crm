import { useLayoutEffect, useRef, type CSSProperties } from 'react';

/** Measure in design pixels, independent of the preview's CSS transform. The height
 * is a budget, not a line clamp: a long name can wrap to more, smaller lines. */
export function fitPropertyTitle(node: HTMLElement) {
  if (!node.clientWidth) return;
  const size = Number(node.dataset.titleSize);
  const height = Number(node.dataset.titleHeight);
  function fits(px: number) {
    node.style.fontSize = px + 'px';
    return node.scrollHeight <= Math.ceil(height) && node.scrollWidth <= node.clientWidth;
  }
  if (fits(size)) return;
  let lo = 1;
  let hi = size;
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  node.style.fontSize = lo + 'px';
}

export function PropertyTitle({ text, size, height, style }: { text: string; size: number; height: number; style: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    let width = 0;
    const fit = () => {
      width = node.clientWidth;
      fitPropertyTitle(node);
    };
    fit();
    const observer = new ResizeObserver(() => {
      if (width !== node.clientWidth) fit();
    });
    observer.observe(node);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [size, height, text, style.fontFamily, style.fontWeight]);

  return (
    <div ref={ref} data-title-size={size} data-title-height={height}
      style={{ ...style, lineHeight: 1.06, fontSize: size, overflowWrap: 'anywhere', whiteSpace: 'normal', flexShrink: 0 }}>
      {text}
    </div>
  );
}
