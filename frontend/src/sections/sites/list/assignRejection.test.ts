import { describe, expect, it } from 'vitest';
import { rejectionFrom } from '@/api/rejection';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';

// Anchors: spec/sites/cases/OMS-FUN-SYC-002 (.35, .44).
//
// The site editor words an untyped store-assignment refusal with
// `rejectionFrom`. A real dictionary, or the fallback sentence-casing would
// pass on any variant name.
setDictionaries({ en: commonEn });
setLocale('en');

const GENERIC = 'Unable to save site';

const error = (details: string) => [
  { message: 'Bad user input', extensions: { details } },
];

describe("OMS-FUN-SYC-002.44 — moving the signed-in user's last store off this server is refused, saying why", () => {
  it('says it is their last store and why it cannot move', () => {
    const rejection = rejectionFrom(error('LocksOutSelf'), GENERIC);
    expect(rejection.message).toContain('your last store on this server');
    expect(rejection.detail).toBeUndefined();
  });
});

describe('OMS-FUN-SYC-002.35 — an assignment naming a store that does not exist reassigns none', () => {
  it('keeps the generic message, with the missing ids behind the disclosure', () => {
    const details = 'StoreDoesNotExist(\n    [\n        "gone",\n    ],\n)';
    const rejection = rejectionFrom(error(details), GENERIC);
    expect(rejection).toEqual({ message: GENERIC, detail: details });
  });
});
