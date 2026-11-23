// The ItemVariant domain module (kdd/domain-modules): fetching an item's
// variants for a line editor's Item variant field, and the pure rules for what
// choosing one seeds and what a save sends. Shared by the stocktake and
// inbound-shipment line editors.
export { fetchItemVariants, type ItemVariant } from './fetchItemVariants';
export {
  variantUpdateField,
  variantVolumeForLine,
  variantVolumePerPack,
} from './itemVariant';
