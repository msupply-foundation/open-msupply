import { createEffect, ErrorBoundary, on } from 'solid-js';
import type { JSX } from 'solid-js';

export interface ScreenErrorBoundaryProps {
  children: JSX.Element;
  /**
   * What stands in for the screen once drawing it has thrown, given a retry
   * that draws it again.
   */
  fallback: (retry: () => void) => JSX.Element;
  /**
   * The address the screen was drawn for. Going somewhere else draws the next
   * screen afresh, so a menu entry or the store picker leaves a failed screen
   * behind without a Try again first. Leave out where nothing beneath the
   * boundary changes with the address.
   */
  address?: () => string;
}

/*
 * An error thrown while a screen is drawn, caught before it stops the whole
 * app drawing (#3543; spec/startup/rules.md § a screen that fails to draw).
 * Without a boundary Solid abandons the render: the page goes white, with no
 * message and nothing to tap, and the only way back is a reload — on Android, a
 * restart.
 *
 * The error reaches the console, since that is where support reads it: Solid's
 * boundary otherwise swallows it.
 */
export const ScreenErrorBoundary = (props: ScreenErrorBoundaryProps) => (
  <ErrorBoundary
    fallback={(error, reset) => {
      console.error('A screen failed to draw:', error);
      // Owned by the fallback, so it ends with it: a retry that draws the
      // screen disposes it, and the next failure starts its own.
      const address = props.address;
      if (address) createEffect(on(address, reset, { defer: true }));
      return props.fallback(reset);
    }}
  >
    {props.children}
  </ErrorBoundary>
);
