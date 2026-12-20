import { useLayoutEffect, useState } from 'react';

// Media queries cannot subtract env() insets. Observe the usable viewport
// so a change in the safe area alone can also switch layouts.
export function useSplitView() {
  const [split, setSplit] = useState(false);
  useLayoutEffect(() => {
    const viewport = document.createElement('div');
    viewport.className = 'safe-viewport';
    document.body.append(viewport);
    const measure = () => setSplit(viewport.getBoundingClientRect().width >= 720);
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    measure();
    return () => {
      observer.disconnect();
      viewport.remove();
    };
  }, []);
  return split;
}
