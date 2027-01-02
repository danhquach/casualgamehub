import { useState } from 'react';

/** How a player wants the boards on a wide screen. Only for this device. */
export interface Layout {
  /** Their own board is on the right. */
  right: boolean;
  /** Their own board is larger than the other one. */
  large: boolean;
}

const KEY = 'match3-battle.layout';
/** All that can be saved. The first one is the default. */
const SAVED = ['left equal', 'left large', 'right equal', 'right large'] as const;

/** Anything that is not known gives the default. */
export function readLayout(saved: string | null): Layout {
  const known = SAVED.find((each) => each === saved) ?? SAVED[0];
  return { right: known.startsWith('right'), large: known.endsWith('large') };
}

export const writeLayout = ({ right, large }: Layout): string =>
  `${right ? 'right' : 'left'} ${large ? 'large' : 'equal'}`;

/** The layout, and how to change a part of it. */
export function useLayout(): [Layout, (change: Partial<Layout>) => void] {
  const [layout, setLayout] = useState(() => {
    try {
      return readLayout(localStorage.getItem(KEY));
    } catch {
      // The browser blocks it.
      return readLayout(null);
    }
  });
  return [
    layout,
    (change) => {
      const next = { ...layout, ...change };
      setLayout(next);
      try {
        localStorage.setItem(KEY, writeLayout(next));
      } catch {
        // Then it only lasts until the page is closed.
      }
    },
  ];
}
