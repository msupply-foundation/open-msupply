import type { Component } from 'solid-js';
import { StepUnavailable } from '../procurement/frame/StepUnavailable';

// The tender page's Items tab (spec/procurement/items/ui-surface.md). It reads
// the page through useTenderPage() and takes no props, as every stage tab does.
// TO-DO: build the Items tab from its ui-surface; until then it shows the
// unavailable-step empty state.
export const ItemsTab: Component = () => <StepUnavailable />;
