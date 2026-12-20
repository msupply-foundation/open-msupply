// Who may set up store properties (Initialise, Configure supply levels): the
// server's rule needs both the central-data and the facility properties
// permission, counted from any of the user's stores, because it checks this
// write with no store (spec/settings/rules.md § Configuration).
//
// The reason names the permission to ask for: the facility properties one
// when that is missing (alone or with the other), and the central-data one
// when only that is missing — "edit facility properties" would be wrong for
// a user who has that permission.

type ConfigurePermission = 'EDIT_CENTRAL_DATA' | 'NAME_PROPERTIES_MUTATE';

export type ConfigureReasonKey =
  | 'messages.edit-facility-properties-not-allowed'
  | 'messages.edit-central-data-not-allowed';

/** The reason key for a user who can't configure, or undefined when they
 *  can. */
export const configureReasonKey = (
  holds: (permission: ConfigurePermission) => boolean
): ConfigureReasonKey | undefined => {
  if (!holds('NAME_PROPERTIES_MUTATE'))
    return 'messages.edit-facility-properties-not-allowed';
  if (!holds('EDIT_CENTRAL_DATA'))
    return 'messages.edit-central-data-not-allowed';
  return undefined;
};
