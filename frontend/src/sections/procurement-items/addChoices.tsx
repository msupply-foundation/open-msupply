import type { JSX } from 'solid-js';
import { CatalogueIcon, PlusCircleIcon, UploadIcon } from '@/ui/icons';
import type { AddChoice } from './itemsList';

/**
 * Each way to add items' icon: on its option in Add items' menu and on its
 * card on the empty page, so the two read as the same choice.
 */
export const addChoiceIcon = (choice: AddChoice): JSX.Element =>
  choice === 'spreadsheet' ? (
    <UploadIcon />
  ) : choice === 'master-list' ? (
    <CatalogueIcon />
  ) : (
    <PlusCircleIcon />
  );
