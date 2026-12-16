// The save-as-you-go primitives (kdd/domain-modules) for screens with no Save
// button: a buffered, identity-seeded, per-field debounced edit store for
// detail views / side panels (createDebouncedEdit), one typed field that
// shows the server's figure (createDebouncedField), clicks and picks that
// show at once with the latest choice saved (createLatestSaves), and the
// keyed one-at-a-time queue saves run on (createSaveQueue). Not an entity
// module like the others under domain/ — the reusable save helpers screens
// hand-rolled, lifted here for other screens to reuse. Each helper's comment
// says when to use which.
export {
  createDebouncedEdit,
  type DebouncedEdit,
  type DebouncedEditOptions,
} from './createDebouncedEdit';
export {
  createDebouncedField,
  type DebouncedField,
  type DebouncedFieldOptions,
} from './createDebouncedField';
export { createLatestSaves, type LatestSaves } from './createLatestSaves';
export { createSaveQueue, type SaveQueue } from './createSaveQueue';
