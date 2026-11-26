import { onCleanup } from 'solid-js';
import { useTenderPage } from './TenderPageContext';
import type { TrackSave } from './saveTracker';

/**
 * A window's saves, for the tender header's save status, under one key. Call
 * it as the window opens, inside the window's component. A save the window
 * couldn't make is forgotten once the window closes: closing gave the change
 * up, and the window said why it wasn't saved while it was open.
 */
export const useWindowSaves = (key: string): TrackSave => {
  const { saves } = useTenderPage();
  onCleanup(() => saves.discard(key));
  return (work, kept) => saves.track(key, work, kept);
};
