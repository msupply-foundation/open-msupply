import type { Component } from 'solid-js';
import { StepUnavailable } from '../procurement/frame/StepUnavailable';

// The tender page's Evaluate tab (spec/procurement/evaluation/ui-surface.md).
// It reads the page through useTenderPage() and takes no props, as every stage
// tab does. TO-DO: build the Evaluate tab from its ui-surface; until then it
// shows the unavailable-step empty state.
export const EvaluateTab: Component = () => <StepUnavailable />;
