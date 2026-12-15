// Documents the HARs don't contain, copied by hand from the Solid front end. Check them against the
// build under test (the path is beside each): a recorded document of the same name wins.
export const extra = {
  // frontend/src/api/auth.generated.ts (3.5.0): sent by an idle tab, see lib/tab.js.
  refreshToken: {
    name: 'refreshToken',
    query:
      'query refreshToken {\n  refreshToken {\n    ... on RefreshToken {\n      __typename\n      token\n    }\n    ... on RefreshTokenError {\n      __typename\n      error {\n        description\n      }\n    }\n  }\n}',
  },
  // frontend/src/api/initialisation.generated.ts (3.5.0): the Sync Now button. Off unless SYNC_NOW_MUTATION=true.
  manualSync: { name: 'manualSync', query: 'mutation manualSync {\n  manualSync\n}' },
};

// frontend/src/api/initialisation.generated.ts (3.5.0): the live sync-status subscription every tab
// holds (scenario liveSync). Only its shape matters to the server: it pushes on change.
export const syncInfoUpdated =
  'subscription syncInfoUpdated { syncInfoUpdated { numberOfRecordsInPushQueue isSyncPaused isMaintenanceMode isSyncApiPaused } }';
