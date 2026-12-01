/*
 * When a visit's charges plugins start afresh (spec/prescriptions rules ›
 * charges): choosing someone else for a new visit drops their state. A
 * `.test.tsx` because this is reactivity: the node project resolves solid-js
 * to its server build, where nothing tracks (vitest.workspace.ts § projects).
 */
import { describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { dropChargesOnNewPatient } from './keptVisit';

const watch = (editing = false) => {
  const [who, setWho] = createSignal('patient-a|false');
  const [isEditing, setEditing] = createSignal(editing);
  const drop = vi.fn();
  const dispose = createRoot(disposeRoot => {
    dropChargesOnNewPatient({ who, editing: isEditing, drop });
    return disposeRoot;
  });
  return { setWho, setEditing, drop, dispose };
};

describe('dropping the charges plugins’ state', () => {
  it('keeps it when the screen opens on a kept visit', () => {
    const { drop, dispose } = watch();
    expect(drop).not.toHaveBeenCalled();
    dispose();
  });

  // OMS-REG-DIS-12.425
  it('drops it when someone else is chosen for a new visit, list empty or not', () => {
    const { setWho, drop, dispose } = watch();
    setWho('patient-b|false');
    expect(drop).toHaveBeenCalledTimes(1);
    // The patient field cleared, then the unnamed patient chosen
    setWho('|false');
    setWho('|true');
    expect(drop).toHaveBeenCalledTimes(3);
    dispose();
  });

  it('keeps it when a re-read leaves who it is for as it was', () => {
    const { setWho, drop, dispose } = watch();
    setWho('patient-a|false');
    expect(drop).not.toHaveBeenCalled();
    dispose();
  });

  it('keeps an edit’s state: its patient is fixed', () => {
    const { setWho, drop, dispose } = watch(true);
    setWho('patient-b|false');
    expect(drop).not.toHaveBeenCalled();
    dispose();
  });
});
