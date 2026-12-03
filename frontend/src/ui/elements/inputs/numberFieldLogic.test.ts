import { describe, expect, it } from 'vitest';
import { getNumberSymbols } from '../../../intl/formatNumber';
import {
  displayString,
  finalizeText,
  isIncomplete,
  processInput,
  roundedFraction,
  stepValue,
  textRepresents,
  valueRewritesText,
  commitReports,
  type NumberFieldConstraints,
} from './numberFieldLogic';

// The behavioural spec of record, ported from the old OMS
// NumericTextInput.test.tsx: each processInput call is one input event over
// the whole prospective text (as fireEvent.change was); finalizeText is blur.
// Deliberate divergences from the old component are marked ⚠ inline.

const o = (
  over: Partial<NumberFieldConstraints> = {}
): NumberFieldConstraints => ({
  min: 0,
  max: 999_999_999,
  decimalLimit: 0,
  ...over,
});

describe('decimal input (decimalLimit 10)', () => {
  const dec = o({ decimalLimit: 10 });

  it('accepts a trailing decimal point without committing', () => {
    const r = processInput('1.', dec, 'en');
    expect(r).toEqual({ accepted: true, text: '1.' });
  });

  it('drops the trailing point on blur', () => {
    expect(finalizeText('1.', dec, 'en')).toEqual({ value: 1, text: '1' });
  });

  it('commits full decimals as typed', () => {
    const r = processInput('1.7001', dec, 'en');
    expect(r).toEqual({
      accepted: true,
      text: '1.7001',
      commit: { value: 1.7001 },
    });
    expect(finalizeText('1.7001', dec, 'en').text).toBe('1.7001');
  });

  it('keeps trailing zeros while typing, trims them on blur', () => {
    // ⚠ old OMS deferred the commit on a trailing zero (it rewrote the text
    // on commit, which would have eaten the zero); we never rewrite text on
    // commit, so committing the equal value is harmless.
    const r = processInput('1.700', dec, 'en');
    expect(r).toEqual({
      accepted: true,
      text: '1.700',
      commit: { value: 1.7 },
    });
    expect(finalizeText('1.700', dec, 'en').text).toBe('1.7');
  });
});

describe('sign handling', () => {
  it('strips a minus when negatives are not allowed', () => {
    const r = processInput('-1.7', o({ decimalLimit: 10 }), 'en');
    expect(r).toEqual({
      accepted: true,
      text: '1.7',
      commit: { value: 1.7, adjustedFrom: -1.7 },
    });
  });

  it('rejects a lone minus when negatives are not allowed', () => {
    expect(processInput('-', o(), 'en')).toEqual({ accepted: false });
  });

  it('accepts a lone minus as incomplete when negatives are allowed', () => {
    const neg = o({ min: -999_999_999 });
    expect(processInput('-', neg, 'en')).toEqual({
      accepted: true,
      text: '-',
    });
    expect(processInput('-5', neg, 'en')).toEqual({
      accepted: true,
      text: '-5',
      commit: { value: -5 },
    });
    expect(finalizeText('-5', neg, 'en')).toEqual({ value: -5, text: '-5' });
  });

  it('walks the negative-decimal entry states, padding on blur', () => {
    const c = o({ min: -999_999_999, decimalLimit: 3, decimalMin: 2 });
    expect(processInput('-0', c, 'en')).toEqual({
      accepted: true,
      text: '-0',
      commit: { value: 0 }, // -0 squashed
    });
    expect(processInput('-0.', c, 'en')).toEqual({
      accepted: true,
      text: '-0.',
    });
    expect(processInput('-0.2', c, 'en')).toEqual({
      accepted: true,
      text: '-0.2',
      commit: { value: -0.2 },
    });
    expect(finalizeText('-0.2', c, 'en')).toEqual({
      value: -0.2,
      text: '-0.20',
    });
  });
});

describe('decimal padding (decimalMin)', () => {
  const c = o({ decimalLimit: 10, decimalMin: 2 });

  it('pads on blur', () => {
    expect(finalizeText('1', c, 'en').text).toBe('1.00');
    expect(finalizeText('1.', c, 'en').text).toBe('1.00');
    expect(finalizeText('1.1', c, 'en').text).toBe('1.10');
    expect(finalizeText('1.123', c, 'en').text).toBe('1.123');
  });

  it('handles decimalLimit < decimalMin', () => {
    const tight = o({ decimalLimit: 1, decimalMin: 3 });
    // A paste past the limit is repaired by rounding…
    expect(processInput('1.11', tight, 'en')).toEqual({
      accepted: true,
      text: '1.1',
      commit: { value: 1.1, adjustedFrom: 1.11 },
    });
    // …and the blur display still pads to decimalMin.
    expect(finalizeText('1.1', tight, 'en').text).toBe('1.100');
  });
});

describe('clearing', () => {
  it('commits undefined immediately when emptied', () => {
    expect(processInput('', o(), 'en')).toEqual({
      accepted: true,
      text: '',
      commit: { value: undefined },
    });
  });

  it('finalizes unparseable text as cleared', () => {
    expect(finalizeText('', o(), 'en')).toEqual({ value: undefined, text: '' });
    expect(finalizeText('-', o({ min: -10 }), 'en')).toEqual({
      value: undefined,
      text: '',
    });
  });
});

// #1336: a field whose parent never stores empty (a count where cleared means
// 0) says so with `emptyValue`, rather than mapping undefined inside onChange.
describe('emptyValue', () => {
  it('clearing commits it, and the text stays empty for the next figure', () => {
    expect(processInput('', o({ emptyValue: 0 }), 'en')).toEqual({
      accepted: true,
      text: '',
      commit: { value: 0, emptied: true },
    });
    expect(processInput('', o({ min: 1, emptyValue: 1 }), 'en')).toEqual({
      accepted: true,
      text: '',
      commit: { value: 1, emptied: true },
    });
  });

  it('a figure typed after clearing is the whole value', () => {
    expect(processInput('5', o({ emptyValue: 0 }), 'en')).toEqual({
      accepted: true,
      text: '5',
      commit: { value: 5 },
    });
  });

  it('left empty, the field commits and shows it, formatted', () => {
    expect(finalizeText('', o({ emptyValue: 0 }), 'en')).toEqual({
      value: 0,
      text: '0',
    });
    expect(
      finalizeText(
        '',
        o({ decimalLimit: 2, decimalMin: 2, emptyValue: 0 }),
        'en'
      )
    ).toEqual({ value: 0, text: '0.00' });
    expect(finalizeText('', o({ emptyValue: 0 }), 'ar')).toEqual({
      value: 0,
      text: '٠',
    });
  });

  it('unparseable text left behind counts as empty', () => {
    expect(finalizeText('-', o({ min: -10, emptyValue: 0 }), 'en')).toEqual({
      value: 0,
      text: '0',
    });
  });

  it('a typed figure is untouched by it', () => {
    expect(finalizeText('7', o({ emptyValue: 0 }), 'en')).toEqual({
      value: 7,
      text: '7',
    });
  });

  // Review on #1591: clearing a prescription batch row already at 0 must
  // still reach its handler, which cancels a pending auto-allocation and
  // marks the line dirty — as clearing to undefined always did.
  it('the clearing keystroke reaches the parent even when it already holds emptyValue', () => {
    const cleared = processInput('', o({ emptyValue: 0 }), 'en');
    const commit = cleared.accepted ? cleared.commit : undefined;
    expect(commitReports(commit?.value, 0, commit?.emptied)).toBe(true);
    expect(commitReports(commit?.value, 7, commit?.emptied)).toBe(true);
  });

  it('without emptyValue, clearing an empty field is not a change', () => {
    const cleared = processInput('', o(), 'en');
    const commit = cleared.accepted ? cleared.commit : undefined;
    expect(commitReports(commit?.value, undefined, commit?.emptied)).toBe(
      false
    );
    expect(commitReports(commit?.value, 3, commit?.emptied)).toBe(true);
  });

  it('otherwise only a change reaches the parent', () => {
    expect(commitReports(0, 0)).toBe(false); // typing 0 over 0
    expect(commitReports(5, 0)).toBe(true);
    expect(commitReports(undefined, undefined)).toBe(false);
  });

  it('without it, clearing still commits undefined', () => {
    expect(processInput('', o(), 'en')).toEqual({
      accepted: true,
      text: '',
      commit: { value: undefined },
    });
    expect(finalizeText('', o(), 'en')).toEqual({ value: undefined, text: '' });
  });
});

describe('grouping', () => {
  it('⚠ does NOT group while typing (old OMS did, and the caret jumped)', () => {
    expect(processInput('1000', o(), 'en')).toEqual({
      accepted: true,
      text: '1000',
      commit: { value: 1000 },
    });
  });

  it('groups on blur', () => {
    expect(finalizeText('1000', o(), 'en')).toEqual({
      value: 1000,
      text: '1,000',
    });
  });

  it('does not group with noFormatting', () => {
    expect(finalizeText('1000', o({ noFormatting: true }), 'en').text).toBe(
      '1000'
    );
  });

  it('accepts pasted grouped text', () => {
    expect(processInput('1,234', o(), 'en')).toEqual({
      accepted: true,
      text: '1234',
      commit: { value: 1234 },
    });
  });
});

describe('gate and repair', () => {
  it('repairs a paste with junk and over-precision', () => {
    expect(processInput('$1,234.567', o({ decimalLimit: 2 }), 'en')).toEqual({
      accepted: true,
      text: '1234.57',
      commit: { value: 1234.57, adjustedFrom: 1234.567 },
    });
  });

  it('rounds a decimal pasted into an integer field', () => {
    // ⚠ old OMS deleted the "." and read "1.5" as 15.
    expect(processInput('1.5', o(), 'en')).toEqual({
      accepted: true,
      text: '1.5',
      commit: { value: 2, adjustedFrom: 1.5 },
    });
  });

  it('drops a letter typed into a number', () => {
    expect(processInput('12a', o(), 'en', '12')).toEqual({ accepted: false });
  });

  it('drops a minus typed in front of a number when negatives are banned', () => {
    // A repair would strip it and report the entry as clamped from -5.
    expect(processInput('-5', o(), 'en', '5')).toEqual({ accepted: false });
  });

  it('repairs a paste over a selection', () => {
    expect(processInput('-5', o(), 'en', '12')).toEqual({
      accepted: true,
      text: '5',
      commit: { value: 5, adjustedFrom: -5 },
    });
  });

  it('rejects unrepairable input', () => {
    expect(processInput('abc', o(), 'en')).toEqual({ accepted: false });
    expect(processInput('1.2.3', o({ decimalLimit: 2 }), 'en')).toEqual({
      accepted: false,
    });
  });
});

describe('a keystroke past the decimal limit', () => {
  const dec2 = o({ decimalLimit: 2 });

  // Each step is one keystroke: the text before it and the text after it.
  const type = (keys: string) => {
    let text = '';
    const seen: string[] = [];
    for (const key of keys) {
      const r = processInput(text + key, dec2, 'en', text);
      if (r.accepted) text = r.text;
      seen.push(text);
    }
    return seen;
  };

  it('is dropped, so typing 0.0001 stays at 0.00 (#1261)', () => {
    expect(type('0.0001')).toEqual(['0', '0.', '0.0', '0.00', '0.00', '0.00']);
  });

  it('never rounds the text up', () => {
    expect(type('0.159')).toEqual(['0', '0.', '0.1', '0.15', '0.15']);
  });

  it('never trims trailing zeros', () => {
    expect(type('0.105')).toEqual(['0', '0.', '0.1', '0.10', '0.10']);
  });
});

describe('a decimal typed into an integer field (open-msupply-internal#1169)', () => {
  // Each step is one keystroke: the text before it and the text after it.
  const type = (keys: string, locale: 'en' | 'fr' = 'en') => {
    let text = '';
    let commit;
    for (const key of keys) {
      const r = processInput(text + key, o(), locale, text);
      if (r.accepted) {
        text = r.text;
        if (r.commit) commit = r.commit;
      }
    }
    return { text, commit };
  };

  it('keeps the decimal point, so typing 1.2 never reads as 12', () => {
    expect(type('1.2')).toEqual({
      text: '1.2',
      commit: { value: 1, adjustedFrom: 1.2 },
    });
  });

  it('reports the rounding of a typed fraction (OMS-REG-SMV-11.33)', () => {
    expect(type('2.5')).toEqual({
      text: '2.5',
      commit: { value: 3, adjustedFrom: 2.5 },
    });
  });

  it('commits nothing for a trailing decimal point', () => {
    expect(processInput('1.', o(), 'en', '1')).toEqual({
      accepted: true,
      text: '1.',
    });
  });

  it('takes the locale decimal separator, and a numpad "."', () => {
    expect(type('1,2', 'fr').commit).toEqual({ value: 1, adjustedFrom: 1.2 });
    expect(type('1.2', 'fr')).toEqual({
      text: '1,2',
      commit: { value: 1, adjustedFrom: 1.2 },
    });
  });

  it('rounds on blur and reports the entry', () => {
    expect(finalizeText('1.2', o(), 'en')).toEqual({
      value: 1,
      text: '1',
      adjustedFrom: 1.2,
    });
  });

  it('names what a typed fraction will be saved as, for the field to say so', () => {
    expect(roundedFraction('1.2', o(), 'en')).toBe(1);
    expect(roundedFraction('2.5', o(), 'en')).toBe(3);
    expect(roundedFraction('1,2', o(), 'fr')).toBe(1);
    expect(roundedFraction('9.7', o({ max: 5 }), 'en')).toBe(5);
  });

  it('says nothing for whole or unfinished text, or a field that takes decimals', () => {
    expect(roundedFraction('12', o(), 'en')).toBeUndefined();
    expect(roundedFraction('1.', o(), 'en')).toBeUndefined();
    expect(roundedFraction('1.0', o(), 'en')).toBeUndefined();
    expect(roundedFraction('', o(), 'en')).toBeUndefined();
    expect(
      roundedFraction('1.2', o({ decimalLimit: 2 }), 'en')
    ).toBeUndefined();
  });

  it('still refuses a second decimal point', () => {
    expect(processInput('1.2.', o(), 'en', '1.2')).toEqual({
      accepted: false,
    });
  });
});

describe('leading zeros', () => {
  it('keeps them in the text while typing, commits the number', () => {
    expect(processInput('000564', o(), 'en')).toEqual({
      accepted: true,
      text: '000564',
      commit: { value: 564 },
    });
  });

  it('collapses them on blur — a NumberField value is a number; digit strings that keep zeros (codes) are TextField territory', () => {
    expect(finalizeText('000564', o(), 'en')).toEqual({
      value: 564,
      text: '564',
    });
    expect(finalizeText('000564', o({ noFormatting: true }), 'en')).toEqual({
      value: 564,
      text: '564',
    });
  });
});

describe('clamping (commit-only while typing; text on blur)', () => {
  const c = o({ min: 10, max: 100 });

  it('clamps the committed value but never the text mid-typing, carrying what was entered (adjustedFrom → the component onClamped)', () => {
    expect(processInput('5', c, 'en')).toEqual({
      accepted: true,
      text: '5',
      commit: { value: 10, adjustedFrom: 5 },
    });
    expect(processInput('50', c, 'en')).toEqual({
      accepted: true,
      text: '50',
      commit: { value: 50 },
    });
    expect(processInput('500', c, 'en')).toEqual({
      accepted: true,
      text: '500',
      commit: { value: 100, adjustedFrom: 500 },
    });
  });

  it('clamps the text on blur, still carrying what was entered', () => {
    expect(finalizeText('5', c, 'en')).toEqual({
      value: 10,
      text: '10',
      adjustedFrom: 5,
    });
    expect(finalizeText('500', c, 'en')).toEqual({
      value: 100,
      text: '100',
      adjustedFrom: 500,
    });
  });

  it('never marks an entry that committed as typed (no false onClamped)', () => {
    expect(processInput('100', c, 'en')).toEqual({
      accepted: true,
      text: '100',
      commit: { value: 100 },
    });
    expect(finalizeText('100', c, 'en')).toEqual({ value: 100, text: '100' });
  });
});

describe('stepping', () => {
  it('steps from 0 (or min) when empty', () => {
    expect(stepValue(undefined, 1, o())).toBe(1);
    expect(stepValue(undefined, -1, o({ min: -10 }))).toBe(-1);
    expect(stepValue(undefined, 1, o({ min: 5 }))).toBe(6);
  });

  it('clamps at the bounds', () => {
    expect(stepValue(9, 10, o({ max: 15 }))).toBe(15);
    expect(stepValue(0, -1, o())).toBe(0);
  });

  it('avoids float noise at the decimal limit', () => {
    expect(stepValue(0.1, 0.2, o({ decimalLimit: 1 }))).toBe(0.3);
  });
});

describe('locales', () => {
  it('fr: comma decimal, aliased numpad dot, spaced grouping', () => {
    const c = o({ decimalLimit: 1 });
    expect(processInput('1234,5', c, 'fr')).toEqual({
      accepted: true,
      text: '1234,5',
      commit: { value: 1234.5 },
    });
    // Numpads emit "." in every locale.
    expect(processInput('1,5', c, 'fr')).toEqual({
      accepted: true,
      text: '1,5',
      commit: { value: 1.5 },
    });
    expect(processInput('1.5', c, 'fr')).toEqual({
      accepted: true,
      text: '1,5',
      commit: { value: 1.5 },
    });
    // Pasted display-formatted text (group = a space character in fr).
    const grouped = displayString(1234.5, c, 'fr');
    expect(processInput(grouped, c, 'fr')).toEqual({
      accepted: true,
      text: '1234,5',
      commit: { value: 1234.5 },
    });
  });

  it('ar: Arabic-Indic digits gate and parse', () => {
    expect(processInput('١٢٣', o(), 'ar')).toEqual({
      accepted: true,
      text: '١٢٣',
      commit: { value: 123 },
    });
    const { decimal } = getNumberSymbols('ar');
    const r = processInput(`١٢${decimal}٥`, o({ decimalLimit: 1 }), 'ar');
    expect(r.accepted && r.commit?.value).toBe(12.5);
  });

  it('prs: extended-Arabic digits gate and parse', () => {
    // Dari and Pashto write extended-Arabic digits, a different digit block
    // from Arabic's — the gate has to admit both.
    expect(processInput('۱۲۳', o(), 'prs')).toEqual({
      accepted: true,
      text: '۱۲۳',
      commit: { value: 123 },
    });
    const { decimal } = getNumberSymbols('ps');
    const r = processInput(`۱۲${decimal}۵`, o({ decimalLimit: 1 }), 'ps');
    expect(r.accepted && r.commit?.value).toBe(12.5);
  });

  it('es: a dot that reads as grouping groups', () => {
    const c = o({ decimalLimit: 1 });
    expect(processInput('1234,5', c, 'es')).toEqual({
      accepted: true,
      text: '1234,5',
      commit: { value: 1234.5 },
    });
    // Spanish groups with "." — pasted display text must parse as 12345.5, not
    // be read as a decimal point. (Spanish only groups from five digits up.)
    // The text keeps its "." as given; blur writes the locale's form.
    const grouped = displayString(12345.5, c, 'es');
    expect(grouped).toBe('12.345,5');
    expect(processInput(grouped, c, 'es')).toEqual({
      accepted: true,
      text: '12.345,5',
      commit: { value: 12345.5 },
    });
    // Three digits after a lone "." read as a group too.
    expect(processInput('1.234', c, 'es')).toEqual({
      accepted: true,
      text: '1.234',
      commit: { value: 1234 },
    });
  });

  // A numpad types "." in every language. Spanish and Portuguese write
  // decimals with a comma and used to drop a lone "." as grouping, saving
  // "1.5" as 15 (OMS-REG-I18N-01.41's rule, which is theirs as much as Lao's).
  it.each(['es', 'pt'] as const)(
    '%s: a lone numpad dot is the decimal point',
    language => {
      expect(processInput('1.5', o({ decimalLimit: 1 }), language)).toEqual({
        accepted: true,
        text: '1.5',
        commit: { value: 1.5 },
      });
    }
  );

  /*
   * Lao groups with "." and writes decimals with "," (OMS-REG-I18N-01.41),
   * but a laptop's numpad types "." — and on desktop Chrome, Lao staff wrote
   * "1,234.5" until the app carried its own Lao data. A lone "." is the
   * decimal point: dropping it as grouping saved "1.5" as 15, silently.
   */
  it('lo: a numpad dot is the decimal point unless it reads as grouping', () => {
    const c = o({ decimalLimit: 2 });
    expect(processInput('1,5', c, 'lo')).toEqual({
      accepted: true,
      text: '1,5',
      commit: { value: 1.5 },
    });
    expect(processInput('1.5', c, 'lo')).toEqual({
      accepted: true,
      text: '1.5',
      commit: { value: 1.5 },
    });
    // Typed a key at a time: "1." is a decimal point waiting for its digits,
    // kept as typed so the digits can still make it a group.
    expect(processInput('1.', c, 'lo')).toEqual({
      accepted: true,
      text: '1.',
    });
    expect(isIncomplete('1.', 'lo')).toBe(true);
    // Pasted display text groups with "." and keeps its comma.
    expect(processInput('1.234,5', c, 'lo')).toEqual({
      accepted: true,
      text: '1.234,5',
      commit: { value: 1234.5 },
    });
    expect(processInput('1.234.567', o(), 'lo')).toEqual({
      accepted: true,
      text: '1.234.567',
      commit: { value: 1234567 },
    });
  });

  // OMS-REG-I18N-01.42. Typed a key at a time, the "." used to become "," at once — so one
  // thousand read "1,000" and was saved as 1, silently. The text keeps the
  // "." and the whole of it decides what the "." is.
  describe.each(['es', 'pt', 'lo'] as const)(
    '%s, typed a key at a time',
    language => {
      const type = (keys: string, c: NumberFieldConstraints) => {
        let text = '';
        let commit;
        for (const key of keys) {
          const r = processInput(text + key, c, language, text);
          if (r.accepted) {
            text = r.text;
            if (r.commit) commit = r.commit;
          }
        }
        return { text, commit };
      };

      it('reads "." and three digits as thousands', () => {
        expect(type('1.000', o())).toEqual({
          text: '1.000',
          commit: { value: 1000 },
        });
        expect(type('12.500', o())).toEqual({
          text: '12.500',
          commit: { value: 12500 },
        });
        expect(type('1.000.000', o())).toEqual({
          text: '1.000.000',
          commit: { value: 1000000 },
        });
        expect(finalizeText('1.000', o(), language)).toEqual({
          value: 1000,
          text: displayString(1000, o(), language),
        });
        expect(roundedFraction('1.000', o(), language)).toBeUndefined();
      });

      it('reads any other "." as the decimal point', () => {
        expect(type('1.5', o({ decimalLimit: 2 }))).toEqual({
          text: '1.5',
          commit: { value: 1.5 },
        });
        expect(type('1.25', o({ decimalLimit: 2 }))).toEqual({
          text: '1.25',
          commit: { value: 1.25 },
        });
        // A whole-number field rounds it and says so.
        expect(type('1.5', o())).toEqual({
          text: '1.5',
          commit: { value: 2, adjustedFrom: 1.5 },
        });
        expect(roundedFraction('1.5', o(), language)).toBe(2);
      });

      it('refuses a "." that cannot be a group', () => {
        expect(type('1..5', o()).text).toBe('1.5');
        expect(type('1.5.', o()).text).toBe('1.5');
        expect(type('1,5.', o({ decimalLimit: 2 })).text).toBe('1,5');
      });
    }
  );
});

describe('sync guards', () => {
  it('textRepresents matches formatted and plain text to the value', () => {
    expect(textRepresents('1,000', 1000, 'en')).toBe(true);
    expect(textRepresents('1000', 1000, 'en')).toBe(true);
    expect(textRepresents('', undefined, 'en')).toBe(true);
    expect(textRepresents('5', 10, 'en')).toBe(false);
    expect(textRepresents('', 0, 'en')).toBe(false);
  });

  // The parent → display decision. #1336: the field cleared commits its
  // emptyValue 0; the parent answering with that 0 — at once, or later from
  // the server — must leave the field empty, not write "0" under the caret.
  it('an emptied field stays empty when its emptyValue comes back', () => {
    const cleared = { value: 0, echo: 10 }; // committed 0; parent still had 10
    expect(valueRewritesText(0, '', true, cleared, 'en')).toBe(false);
    // A field already at 0 cleared: the parent's 0 never changed.
    expect(valueRewritesText(0, '', true, { value: 0, echo: 0 }, 'en')).toBe(
      false
    );
  });

  it("the field's own commit echoing back, transformed or not, keeps the text", () => {
    expect(
      valueRewritesText(12, '12', true, { value: 12, echo: 10 }, 'en')
    ).toBe(false);
    // The parent rounded 125 doses up to 140 (whole vials): kept until blur.
    expect(
      valueRewritesText(140, '125', true, { value: 125, echo: 140 }, 'en')
    ).toBe(false);
  });

  it('a genuinely external change rewrites the text', () => {
    expect(valueRewritesText(7, '5', false, undefined, 'en')).toBe(true);
    expect(valueRewritesText(7, '5', true, { value: 5, echo: 5 }, 'en')).toBe(
      true
    );
    // Without emptyValue, a cleared field's undefined answered with 0 is the
    // parent's own figure — shown.
    expect(
      valueRewritesText(0, '', false, { value: undefined, echo: 10 }, 'en')
    ).toBe(true);
  });

  it('text already showing the value, or mid-entry, is left alone', () => {
    expect(valueRewritesText(1000, '1,000', false, undefined, 'en')).toBe(
      false
    );
    expect(valueRewritesText(3, '-', true, undefined, 'en')).toBe(false);
    expect(valueRewritesText(3, '-', false, undefined, 'en')).toBe(true);
  });

  it('isIncomplete flags entry states only', () => {
    expect(isIncomplete('-', 'en')).toBe(true);
    expect(isIncomplete('1.', 'en')).toBe(true);
    expect(isIncomplete('5', 'en')).toBe(false);
    expect(isIncomplete('', 'en')).toBe(false);
  });
});
