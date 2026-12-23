import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { durationMs } from '@/styles/motion';

// Measure before canceling a running resize so a reversal starts at the visible height.
export function useAnimatedResize() {
  const animation = useRef<Animation>(null);
  return (element: HTMLElement, change: () => void, transitionPage = false) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animation.current?.cancel();
      change();
      return;
    }
    const update = () => {
      const from = element.getBoundingClientRect().height;
      animation.current?.cancel();
      flushSync(change);
      const to = element.getBoundingClientRect().height;
      if (from === to) return;
      const frame = (height: number) => ({ height: `${height}px`, overflow: 'hidden' });
      const style = getComputedStyle(element);
      animation.current = element.animate([frame(from), frame(to)], {
        duration: durationMs(style, '--duration-layout'),
        easing: style.getPropertyValue('--ease-standard'),
      });
    };
    if (transitionPage && document.startViewTransition) document.startViewTransition(update);
    else update();
  };
}
