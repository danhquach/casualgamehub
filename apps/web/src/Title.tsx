import { useEffect, useRef, type ReactNode } from 'react';

let pageOpened = false;

/**
 * The heading of a screen. Takes the focus when the button that led here is gone, so keyboard and
 * screen reader users continue from the new screen. Not when the page opens: they start at the top.
 */
export function Title({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (pageOpened && document.activeElement === document.body) heading.current?.focus();
    // Not at once: in development, React runs this effect twice.
    setTimeout(() => (pageOpened = true));
  }, []);
  return (
    <h2 ref={heading} tabIndex={-1}>
      {children}
    </h2>
  );
}
