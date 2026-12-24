import { describe, expect, it } from 'vitest';
import {
  cleanArguments,
  dateArgumentDay,
  dateArgumentValue,
  dateFieldBounds,
  dateFieldViolation,
  dateRangeViolation,
  instantToLocalDate,
  numberFieldViolation,
  parseArgumentSchema,
  periodSearchWrites,
  scheduleCascadeWrites,
  seedDefaults,
  storeListIds,
  storeListValue,
  type ParsedField,
} from './schema';

// The real item-list report schema shape (the ItemListFilters form), embedded
// as the fixture. jsonSchema is draft-07 with the top-level `allOf` + `$ref` +
// `definitions` layering the real backend emits; uiSchema is the flat element
// list. Covers every property/control shape the interpreter must handle:
// text (nullable), master-list picker, boolean with `invert`, plain boolean,
// enum with `show` labels, enum from raw values, and a SortToggle.
const itemListJsonSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  allOf: [{ $ref: '#/definitions/ItemListFilters' }],
  definitions: {
    ItemListFilters: {
      type: 'object',
      properties: {
        itemCode: { type: ['string', 'null'] },
        itemName: { type: ['string', 'null'] },
        masterListId: { type: ['string', 'null'] },
        isActive: { type: ['boolean', 'null'], default: true },
        onlyOutOfStock: { type: 'boolean', default: false },
        venCategory: { enum: ['V', 'E', 'N'], type: ['string', 'null'] },
        sort: { enum: ['name', 'code', 'stockOnHand'], type: 'string' },
        dir: { format: 'SortToggle', enum: ['asc', 'desc'] },
      },
    },
  },
};

const itemListUiSchema = {
  type: 'VerticalLayout',
  elements: [
    { type: 'Control', scope: '#/properties/itemCode', label: 'Item code' },
    { type: 'Control', scope: '#/properties/itemName', label: 'Item name' },
    {
      type: 'MasterListSearch',
      scope: '#/properties/masterListId',
      label: 'Master list',
    },
    {
      type: 'Control',
      scope: '#/properties/isActive',
      label: 'Include inactive items',
      options: { invert: true },
    },
    {
      type: 'Control',
      scope: '#/properties/onlyOutOfStock',
      label: 'Only out of stock',
      options: { useDebounce: false },
    },
    {
      type: 'Control',
      scope: '#/properties/venCategory',
      label: 'VEN category',
      options: {
        show: [
          ['V', 'Vital'],
          ['E', 'Essential'],
          ['N', 'Non-essential'],
        ],
      },
    },
    { type: 'Control', scope: '#/properties/sort', label: 'Sort by' },
    { type: 'SortToggle', scope: '#/properties/dir', label: 'Direction' },
  ],
};

const itemListSchema = {
  jsonSchema: itemListJsonSchema,
  uiSchema: itemListUiSchema,
};

const byKey = (fields: ParsedField[], key: string): ParsedField => {
  const field = fields.find(f => f.key === key);
  if (!field) throw new Error(`no field for ${key}`);
  return field;
};

describe('parseArgumentSchema — item-list shape', () => {
  const fields = parseArgumentSchema(itemListSchema);

  it('preserves uiSchema element order and maps each to a kind', () => {
    expect(fields.map(f => [f.key, f.kind])).toEqual([
      ['itemCode', 'text'],
      ['itemName', 'text'],
      ['masterListId', 'masterList'],
      ['isActive', 'boolean'],
      ['onlyOutOfStock', 'boolean'],
      ['venCategory', 'enum'],
      ['sort', 'enum'],
      ['dir', 'sortToggle'],
    ]);
  });

  it('resolves properties through allOf/$ref/definitions', () => {
    // itemCode only exists under definitions.ItemListFilters.properties; the
    // Control resolving to `text` proves the one-level $ref was followed.
    expect(byKey(fields, 'itemCode')).toEqual({
      kind: 'text',
      key: 'itemCode',
      label: 'Item code',
      nullable: true,
      readOnly: false,
      required: false,
    });
  });

  it('reads a nullable string Control as text', () => {
    const field = byKey(fields, 'itemName');
    if (field.kind !== 'text') throw new Error('expected text');
    expect(field.nullable).toBe(true);
  });

  it('maps custom picker elements to their kinds by element type', () => {
    expect(byKey(fields, 'masterListId')).toEqual({
      kind: 'masterList',
      key: 'masterListId',
      label: 'Master list',
      nullable: true,
    });
    expect(byKey(fields, 'dir')).toEqual({
      kind: 'sortToggle',
      key: 'dir',
      label: 'Direction',
      nullable: false,
    });
  });

  it('maps ProgramSearch with its option flags (OMS-REG-RPT-10.22)', () => {
    const parsed = parseArgumentSchema({
      jsonSchema: {
        properties: {
          programId: { type: 'string' },
          vaccineProgramId: { type: 'string' },
        },
      },
      uiSchema: {
        elements: [
          {
            type: 'ProgramSearch',
            scope: '#/properties/programId',
            label: 'Program',
            options: { allProgramsOption: true },
          },
          {
            type: 'ProgramSearch',
            scope: '#/properties/vaccineProgramId',
            label: 'Vaccine program',
            options: { programType: 'immunisation', clearable: true },
          },
        ],
      },
    });
    expect(parsed[0]).toEqual({
      kind: 'programSearch',
      key: 'programId',
      label: 'Program',
      nullable: false,
      required: false,
      immunisationOnly: false,
      allPrograms: true,
      clearable: false,
    });
    expect(parsed[1]).toEqual({
      kind: 'programSearch',
      key: 'vaccineProgramId',
      label: 'Vaccine program',
      nullable: false,
      required: false,
      immunisationOnly: true,
      allPrograms: false,
      clearable: true,
    });
  });

  it('carries invert on the flagged boolean and not on a plain one', () => {
    const isActive = byKey(fields, 'isActive');
    const onlyOutOfStock = byKey(fields, 'onlyOutOfStock');
    if (isActive.kind !== 'boolean' || onlyOutOfStock.kind !== 'boolean')
      throw new Error('expected boolean fields');
    expect(isActive.invert).toBe(true);
    expect(isActive.default).toBe(true);
    expect(onlyOutOfStock.invert).toBe(false);
    expect(onlyOutOfStock.default).toBe(false);
  });

  it('builds enum options from `show` value/label pairs', () => {
    const field = byKey(fields, 'venCategory');
    if (field.kind !== 'enum') throw new Error('expected enum');
    expect(field.options).toEqual([
      { value: 'V', label: 'Vital' },
      { value: 'E', label: 'Essential' },
      { value: 'N', label: 'Non-essential' },
    ]);
  });

  it('builds enum options from raw values when no `show` is given', () => {
    const field = byKey(fields, 'sort');
    if (field.kind !== 'enum') throw new Error('expected enum');
    expect(field.options).toEqual([
      { value: 'name', label: 'name' },
      { value: 'code', label: 'code' },
      { value: 'stockOnHand', label: 'stockOnHand' },
    ]);
  });
});

describe('parseArgumentSchema — input normalisation', () => {
  it('accepts jsonSchema/uiSchema as JSON strings, not just objects', () => {
    const fromStrings = parseArgumentSchema({
      jsonSchema: JSON.stringify(itemListJsonSchema),
      uiSchema: JSON.stringify(itemListUiSchema),
    });
    expect(fromStrings).toEqual(parseArgumentSchema(itemListSchema));
  });

  it('resolves a plain `{ properties }` schema without allOf/$ref', () => {
    const fields = parseArgumentSchema({
      jsonSchema: { properties: { itemName: { type: 'string' } } },
      uiSchema: {
        elements: [
          { type: 'Control', scope: '#/properties/itemName', label: 'Name' },
        ],
      },
    });
    expect(fields).toEqual([
      {
        kind: 'text',
        key: 'itemName',
        label: 'Name',
        nullable: false,
        readOnly: false,
        required: false,
      },
    ]);
  });

  it('returns no fields for empty or garbage input', () => {
    expect(parseArgumentSchema({ jsonSchema: null, uiSchema: null })).toEqual(
      []
    );
    expect(
      parseArgumentSchema({ jsonSchema: '{bad', uiSchema: '{bad' })
    ).toEqual([]);
  });
});

describe('parseArgumentSchema — unsupported fallback', () => {
  it('degrades an unknown element type, preserving the type name', () => {
    const fields = parseArgumentSchema({
      jsonSchema: { properties: {} },
      uiSchema: {
        elements: [
          {
            type: 'HologramSearch',
            scope: '#/properties/hologramId',
            label: 'Hologram',
          },
        ],
      },
    });
    expect(fields).toEqual([
      {
        kind: 'unsupported',
        key: 'hologramId',
        label: 'Hologram',
        elementType: 'HologramSearch',
      },
    ]);
  });

  it('degrades a Control whose jsonSchema property is missing', () => {
    const fields = parseArgumentSchema({
      jsonSchema: { properties: {} },
      uiSchema: {
        elements: [
          { type: 'Control', scope: '#/properties/ghost', label: 'Ghost' },
        ],
      },
    });
    expect(fields).toEqual([
      {
        kind: 'unsupported',
        key: 'ghost',
        label: 'Ghost',
        elementType: 'Control',
      },
    ]);
  });
});

// The expiring-items shape (real backend fixture, abridged): numeric
// preference thresholds marked readOnly, a date-formatted string, and a
// definition-level `required` list (the encounters report's shape).
const stockFiltersSchema = {
  jsonSchema: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    allOf: [{ $ref: '#/definitions/StockFilters' }],
    definitions: {
      StockFilters: {
        properties: {
          expiryDate: { type: 'string', format: 'date' },
          fromDatetime: { type: 'string', format: 'date-time' },
          monthsItemsExpire: { type: 'number', readOnly: true },
          monthsOverstock: { type: 'number' },
          programId: { type: 'string' },
        },
        required: ['programId'],
      },
    },
  },
  uiSchema: {
    elements: [
      { type: 'Control', scope: '#/properties/expiryDate', label: 'Expiry' },
      { type: 'Control', scope: '#/properties/fromDatetime', label: 'From' },
      {
        type: 'Control',
        scope: '#/properties/monthsItemsExpire',
        label: 'Expiring period',
      },
      {
        type: 'Control',
        scope: '#/properties/monthsOverstock',
        label: 'Months overstock',
      },
      { type: 'Control', scope: '#/properties/programId', label: 'Program' },
    ],
  },
};

describe('parseArgumentSchema — numbers, dates, readOnly, required', () => {
  const fields = parseArgumentSchema(stockFiltersSchema);

  it('maps number properties to the number kind, carrying readOnly', () => {
    expect(byKey(fields, 'monthsItemsExpire')).toEqual({
      kind: 'number',
      key: 'monthsItemsExpire',
      label: 'Expiring period',
      nullable: false,
      readOnly: true,
      required: false,
      default: undefined,
      integer: false,
      minimum: undefined,
      maximum: undefined,
    });
    const editable = byKey(fields, 'monthsOverstock');
    if (editable.kind !== 'number') throw new Error('expected number');
    expect(editable.readOnly).toBe(false);
  });

  it('maps date and date-time formatted strings to the date kind', () => {
    expect(byKey(fields, 'expiryDate')).toEqual({
      kind: 'date',
      key: 'expiryDate',
      label: 'Expiry',
      nullable: false,
      readOnly: false,
      required: false,
      dateTime: false,
      dateOnly: false,
      monthOnly: false,
      dateAsEndOfDay: false,
      disableFuture: false,
      minKey: undefined,
      maxKey: undefined,
    });
    const fromDatetime = byKey(fields, 'fromDatetime');
    if (fromDatetime.kind !== 'date') throw new Error('expected date');
    expect(fromDatetime.dateTime).toBe(true);
  });

  it('reads a definition-level required list through the $ref', () => {
    const programId = byKey(fields, 'programId');
    if (programId.kind !== 'text') throw new Error('expected text');
    expect(programId.required).toBe(true);
  });
});

describe('cleanArguments', () => {
  const fields = parseArgumentSchema(stockFiltersSchema);

  it('strips empty values and coerces number-field text to numbers', () => {
    expect(
      cleanArguments(fields, {
        expiryDate: '2026-07-31',
        monthsOverstock: '6.5',
        monthsItemsExpire: 4, // untouched seed stays a number
        programId: '',
        timezone: 'Pacific/Auckland',
        untouched: undefined,
      })
    ).toEqual({
      expiryDate: '2026-07-31',
      monthsOverstock: 6.5,
      monthsItemsExpire: 4,
      timezone: 'Pacific/Auckland',
    });
  });

  it('drops an unparseable number leftover like an empty', () => {
    expect(cleanArguments(fields, { monthsOverstock: '.' })).toEqual({});
  });

  it('omits a cleared enum choice entirely (OMS-REG-RPT-10.42 via OMS-REG-RPT-10.15)', () => {
    // Clearing an enum pick writes its key undefined in the form store; the
    // submitted arguments must omit the key, not send an empty value.
    const enumFields = parseArgumentSchema(itemListSchema);
    expect(
      cleanArguments(enumFields, { venCategory: undefined, sort: 'name' })
    ).toEqual({ sort: 'name' });
  });

  it('sends a field whose schema declares default: null as null when left empty (OMS-REG-RPT-10.16)', () => {
    // Afghanistan's Vaccine Utilisation month: its SQL binds $month, which
    // must be present (null = the current month), as the React UI sends it.
    const monthFields = parseArgumentSchema({
      jsonSchema: {
        type: 'object',
        allOf: [{ $ref: '#/definitions/Filters' }],
        definitions: {
          Filters: {
            properties: {
              month: {
                format: 'date-time',
                type: ['string', 'null'],
                default: null,
              },
            },
          },
        },
      },
      uiSchema: {
        type: 'VerticalLayout',
        elements: [{ type: 'Control', scope: '#/properties/month' }],
      },
    });
    const seed = seedDefaults(monthFields, {});
    expect(seed.month).toBeNull();
    expect(cleanArguments(monthFields, { month: null })).toEqual({
      month: null,
    });
    // Cleared after picking, or absent from a reopened form: still null.
    expect(cleanArguments(monthFields, { month: '' })).toEqual({ month: null });
    expect(cleanArguments(monthFields, {})).toEqual({ month: null });
    expect(
      cleanArguments(monthFields, { month: '2026-09-30T12:00:00.000Z' })
    ).toEqual({ month: '2026-09-30T12:00:00.000Z' });
  });

  it('sends a master list picker whose schema declares default: null as null when left empty (OMS-REG-RPT-10.16)', () => {
    // The transaction reports' SQL binds $masterListId, null = every item.
    const masterListFields = parseArgumentSchema({
      jsonSchema: {
        type: 'object',
        properties: {
          masterListId: { type: ['string', 'null'], default: null },
        },
      },
      uiSchema: {
        type: 'VerticalLayout',
        elements: [
          { type: 'MasterListSearch', scope: '#/properties/masterListId' },
        ],
      },
    });
    expect(seedDefaults(masterListFields, {}).masterListId).toBeNull();
    expect(cleanArguments(masterListFields, {})).toEqual({
      masterListId: null,
    });
    expect(
      cleanArguments(masterListFields, { masterListId: 'essential' })
    ).toEqual({ masterListId: 'essential' });
  });

  it('edits a monthOnly date-time element as a month, submitted as its 1st (OMS-REG-RPT-10.44)', () => {
    // Afghanistan's Vaccine Utilisation month (its arguments_ui.json).
    const [month] = parseArgumentSchema({
      jsonSchema: {
        type: 'object',
        properties: {
          month: { format: 'date-time', type: ['string', 'null'] },
        },
      },
      uiSchema: {
        type: 'VerticalLayout',
        elements: [
          {
            type: 'Control',
            scope: '#/properties/month',
            options: { monthOnly: true },
          },
        ],
      },
    });
    if (month.kind !== 'date') throw new Error('expected date');
    expect(month).toMatchObject({ dateTime: true, monthOnly: true });
    // The React UI's startOfMonth(picked).toISOString().
    expect(dateArgumentValue(month, '2026-10-01')).toBe(
      new Date(2026, 9, 1).toISOString()
    );
  });
});

// The Pending Encounters shape (real backend fixture, abridged): a required
// `programId` driven by a PatientProgramSearch control, and a single
// `startDatetime` property (type object|null) driven by a DateRange control.
// The editing store holds { start, end } calendar dates under that one key;
// cleanArguments widens them to the wire DatetimeFilterInput.
const dateRangeSchema = {
  jsonSchema: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    allOf: [{ $ref: '#/definitions/Filters' }],
    definitions: {
      Filters: {
        properties: {
          programId: { type: 'string' },
          startDatetime: { type: ['object', 'null'], format: 'date-time' },
        },
        required: ['programId'],
      },
    },
  },
  uiSchema: {
    elements: [
      {
        type: 'PatientProgramSearch',
        scope: '#/properties/programId',
        label: 'Program',
      },
      {
        type: 'DateRange',
        scope: '#/properties/startDatetime',
        label: '',
        options: { dateOnly: true },
      },
    ],
  },
};

describe('cleanArguments — DateRange', () => {
  const fields = parseArgumentSchema(dateRangeSchema);

  it('parses the DateRange control to the dateRange kind', () => {
    expect(byKey(fields, 'startDatetime')).toEqual({
      kind: 'dateRange',
      key: 'startDatetime',
      label: '',
      nullable: true,
      required: false,
      requiredBothDates: false,
      disableFuture: false,
    });
  });

  it('never blocks OK on an optional range left empty', () => {
    const range = byKey(fields, 'startDatetime');
    if (range.kind !== 'dateRange') throw new Error('expected dateRange');
    expect(dateRangeViolation(range, undefined)).toBeUndefined();
    expect(
      dateRangeViolation(range, { start: '2026-07-01', end: '' })
    ).toBeUndefined();
  });

  it('parses PatientProgramSearch to the program kind, carrying required', () => {
    expect(byKey(fields, 'programId')).toEqual({
      kind: 'program',
      key: 'programId',
      label: 'Program',
      nullable: false,
      required: true,
    });
  });

  it('passes a program context id through untouched on submit', () => {
    expect(cleanArguments(fields, { programId: 'hiv-context' })).toEqual({
      programId: 'hiv-context',
    });
  });

  it('widens both ends to a DatetimeFilterInput (inclusive local day)', () => {
    expect(
      cleanArguments(fields, {
        startDatetime: { start: '2026-07-01', end: '2026-07-31' },
      })
    ).toEqual({
      startDatetime: {
        afterOrEqualTo: new Date('2026-07-01T00:00:00').toISOString(),
        beforeOrEqualTo: new Date('2026-07-31T23:59:59.999').toISOString(),
      },
    });
  });

  it('omits an empty end (or start) rather than sending a blank', () => {
    expect(
      cleanArguments(fields, {
        startDatetime: { start: '2026-07-01', end: '' },
      })
    ).toEqual({
      startDatetime: {
        afterOrEqualTo: new Date('2026-07-01T00:00:00').toISOString(),
      },
    });
  });

  it('drops the key entirely when both ends are empty', () => {
    expect(
      cleanArguments(fields, { startDatetime: { start: '', end: '' } })
    ).toEqual({});
  });
});

// Liberia inventory-adjustments shape: a required DateRange with both options.
const requiredDateRangeSchema = {
  jsonSchema: {
    allOf: [{ $ref: '#/definitions/Filters' }],
    definitions: {
      Filters: {
        properties: {
          programId: { type: 'string' },
          dateRange: { type: ['object'], format: 'date-time' },
        },
        required: ['programId', 'dateRange'],
      },
    },
  },
  uiSchema: {
    elements: [
      {
        type: 'DateRange',
        scope: '#/properties/dateRange',
        label: '',
        options: { disableFuture: true, requiredBothDates: true },
      },
    ],
  },
};

// Laos Expiring items vs cover's months of usage, plus a maximum.
const boundedNumberSchema = {
  jsonSchema: {
    type: 'object',
    properties: {
      monthlyConsumptionLookBackPeriod: {
        type: 'integer',
        minimum: 1,
        maximum: 24,
      },
      markup: { type: 'number', minimum: 0 },
      plain: { type: 'number' },
    },
    required: ['monthlyConsumptionLookBackPeriod'],
  },
  uiSchema: {
    type: 'VerticalLayout',
    elements: [
      {
        type: 'Control',
        scope: '#/properties/monthlyConsumptionLookBackPeriod',
        label: 'AMC lookback period',
      },
      { type: 'Control', scope: '#/properties/markup', label: 'Markup' },
      { type: 'Control', scope: '#/properties/plain', label: 'Plain' },
    ],
  },
};

describe('numberFieldViolation (OMS-REG-RPT-10.47, .48)', () => {
  const fields = parseArgumentSchema(boundedNumberSchema);
  const numberField = (key: string) => {
    const field = byKey(fields, key);
    if (field.kind !== 'number') throw new Error('expected number');
    return field;
  };
  const months = numberField('monthlyConsumptionLookBackPeriod');
  const markup = numberField('markup');
  const plain = numberField('plain');

  it('carries the whole-number type and bounds through the parse', () => {
    expect(months).toMatchObject({ integer: true, minimum: 1, maximum: 24 });
    expect(markup).toMatchObject({ integer: false, minimum: 0 });
    expect(plain).toMatchObject({
      integer: false,
      minimum: undefined,
      maximum: undefined,
    });
  });

  it('blocks a fraction where the schema asks for a whole number (OMS-REG-RPT-10.47)', () => {
    expect(numberFieldViolation(months, 2.5)).toBe('integer');
  });

  it('allows a fraction in a plain number field', () => {
    expect(numberFieldViolation(markup, 0.25)).toBeUndefined();
  });

  it('blocks a value below the minimum or above the maximum (OMS-REG-RPT-10.48)', () => {
    expect(numberFieldViolation(months, 0)).toBe('min');
    expect(numberFieldViolation(months, 25)).toBe('max');
  });

  it('allows the bounds themselves', () => {
    expect(numberFieldViolation(months, 1)).toBeUndefined();
    expect(numberFieldViolation(months, 24)).toBeUndefined();
    expect(numberFieldViolation(markup, 0)).toBeUndefined();
  });

  it('leaves an empty field to the required check', () => {
    expect(numberFieldViolation(months, undefined)).toBeUndefined();
  });

  it('enforces nothing on a number field with no bounds', () => {
    expect(numberFieldViolation(plain, -3.75)).toBeUndefined();
  });
});

describe('dateRangeViolation', () => {
  const range = byKey(
    parseArgumentSchema(requiredDateRangeSchema),
    'dateRange'
  );
  if (range.kind !== 'dateRange') throw new Error('expected dateRange');

  it('carries required and the element options through the parse', () => {
    expect(range).toMatchObject({
      required: true,
      requiredBothDates: true,
      disableFuture: true,
    });
  });

  it('blocks OK on a required range left empty (OMS-REG-RPT-10.13)', () => {
    expect(dateRangeViolation(range, undefined)).toBe('required');
  });

  it('blocks OK on a range with one end picked (OMS-REG-RPT-10.45)', () => {
    expect(dateRangeViolation(range, { start: '2026-11-01', end: '' })).toBe(
      'bothDates'
    );
    expect(dateRangeViolation(range, { start: '', end: '2026-11-30' })).toBe(
      'bothDates'
    );
  });

  it('lets a complete range through', () => {
    expect(
      dateRangeViolation(range, { start: '2026-11-01', end: '2026-11-30' })
    ).toBeUndefined();
  });

  it('allows one end when the element does not ask for both', () => {
    const oneEndOk = { ...range, requiredBothDates: false };
    expect(
      dateRangeViolation(oneEndOk, { start: '2026-11-01', end: '' })
    ).toBeUndefined();
    expect(dateRangeViolation(oneEndOk, undefined)).toBe('required');
  });
});

describe('seedDefaults', () => {
  const prefs = {
    monthsOverstock: 6,
    monthsUnderstock: 3,
    monthsItemsExpire: 4,
    monthlyConsumptionLookBackPeriod: 12,
  };

  it('seeds the preference keys, timezone, and schema defaults', () => {
    const fields = parseArgumentSchema(itemListSchema);
    const seed = seedDefaults(fields, prefs);

    // Preference seed (the real app's observed URL arguments).
    expect(seed.monthlyConsumptionLookBackPeriod).toBe(12);
    expect(seed.monthsOverstock).toBe(6);
    expect(seed.monthsUnderstock).toBe(3);
    expect(seed.monthsItemsExpire).toBe(4);
    expect(typeof seed.timezone).toBe('string');
    expect((seed.timezone as string).length).toBeGreaterThan(0);

    // Schema defaults (raw values — invert is a display concern only).
    expect(seed.isActive).toBe(true);
    expect(seed.onlyOutOfStock).toBe(false);
  });

  it('does not invent values for schema fields without a default', () => {
    const fields = parseArgumentSchema(itemListSchema);
    const seed = seedDefaults(fields, prefs);
    expect('itemCode' in seed).toBe(false);
    expect('venCategory' in seed).toBe(false);
    expect('sort' in seed).toBe(false);
    expect('dir' in seed).toBe(false);
  });

  it('omits preference keys absent from the prefs object', () => {
    const seed = seedDefaults([], {});
    expect('monthsOverstock' in seed).toBe(false);
    expect('monthlyConsumptionLookBackPeriod' in seed).toBe(false);
    // timezone is always seeded.
    expect(typeof seed.timezone).toBe('string');
  });
});

// The five search/cascade controls (OMS-REG-RPT-10.25–.35), shaped like the
// shipped schemas that use them: the standard outbound-shipments NameSearch,
// the Afghanistan stock-delivery-record ItemSearch (with its control-less
// `itemName` companion property), the Niger inventory_adjustments
// ReasonOptionSearch, the standard per-period reports' two PeriodSearch modes,
// and the Congo quarterly requisition's ScheduleForm.
const searchControlsSchema = {
  jsonSchema: {
    type: 'object',
    properties: {
      otherPartyId: { type: ['string', 'null'] },
      itemId: { type: 'string' },
      itemName: { type: 'string' },
      reasonOptionId: { type: ['string', 'null'] },
      periodId: { type: 'string' },
      after: { format: 'date-time', type: 'string' },
      schedule: { type: 'object' },
    },
    required: ['itemId'],
  },
  uiSchema: {
    type: 'VerticalLayout',
    elements: [
      {
        type: 'NameSearch',
        scope: '#/properties/otherPartyId',
        label: 'Customer',
        options: { nameType: 'customer' },
      },
      { type: 'ItemSearch', scope: '#/properties/itemId', label: 'Item' },
      {
        type: 'ReasonOptionSearch',
        scope: '#/properties/reasonOptionId',
        label: 'Reason',
      },
      {
        type: 'PeriodSearch',
        scope: '#/properties/periodId',
        label: 'Period',
        options: { findByProgram: true, clearable: true },
      },
      {
        type: 'PeriodSearch',
        scope: '#/properties/after',
        label: 'Period (span)',
        options: { findByProgram: false },
      },
      {
        type: 'ScheduleForm',
        scope: '#/properties/schedule',
        label: 'Schedule',
      },
    ],
  },
};

describe('parseArgumentSchema — search controls (OMS-REG-RPT-10.25–.35)', () => {
  const fields = parseArgumentSchema(searchControlsSchema);

  it('maps NameSearch with its party role (OMS-REG-RPT-10.25)', () => {
    expect(byKey(fields, 'otherPartyId')).toEqual({
      kind: 'nameSearch',
      key: 'otherPartyId',
      label: 'Customer',
      nullable: true,
      required: false,
      role: 'customer',
    });
  });

  it('degrades a role-less NameSearch to unsupported, not nothing', () => {
    const parsed = parseArgumentSchema({
      jsonSchema: { properties: { otherPartyId: { type: 'string' } } },
      uiSchema: {
        elements: [
          {
            type: 'NameSearch',
            scope: '#/properties/otherPartyId',
            label: 'Party',
          },
        ],
      },
    });
    expect(parsed[0]).toEqual({
      kind: 'unsupported',
      key: 'otherPartyId',
      label: 'Party',
      elementType: 'NameSearch',
    });
  });

  it('maps ItemSearch, carrying required (OMS-REG-RPT-10.28)', () => {
    expect(byKey(fields, 'itemId')).toEqual({
      kind: 'itemSearch',
      key: 'itemId',
      label: 'Item',
      nullable: false,
      required: true,
    });
  });

  it('maps ReasonOptionSearch (OMS-REG-RPT-10.30)', () => {
    expect(byKey(fields, 'reasonOptionId').kind).toBe('reasonOption');
  });

  it('maps both PeriodSearch modes with their option flags (OMS-REG-RPT-10.31)', () => {
    expect(byKey(fields, 'periodId')).toEqual({
      kind: 'periodSearch',
      key: 'periodId',
      label: 'Period',
      nullable: false,
      required: false,
      findByProgram: true,
      clearable: true,
    });
    expect(byKey(fields, 'after')).toMatchObject({
      kind: 'periodSearch',
      findByProgram: false,
      clearable: false,
    });
  });

  it('maps ScheduleForm (OMS-REG-RPT-10.35)', () => {
    expect(byKey(fields, 'schedule')).toEqual({
      kind: 'scheduleForm',
      key: 'schedule',
      label: 'Schedule',
      requiredKeys: [],
    });
  });

  it('collects required cascade keys from the schema, Congo-style (OMS-REG-RPT-10.35)', () => {
    // The Congo quarterly requisition marks after/before/programId required —
    // keys OUTSIDE the element's own scope, but rendered by the cascade, so
    // they gate OK. scheduleId/periodId stay optional there.
    const parsed = parseArgumentSchema({
      jsonSchema: {
        type: 'object',
        properties: { schedule: { type: 'object' } },
        required: ['after', 'before', 'programId'],
      },
      uiSchema: {
        elements: [
          {
            type: 'ScheduleForm',
            scope: '#/properties/schedule',
            label: 'Schedule',
          },
        ],
      },
    });
    expect(parsed[0]).toMatchObject({
      kind: 'scheduleForm',
      requiredKeys: ['programId', 'after', 'before'],
    });
  });
});

describe('periodSearchWrites (OMS-REG-RPT-10.31)', () => {
  const period = {
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
  };

  it('writes the id alone when scoped at periodId', () => {
    expect(periodSearchWrites('periodId', period)).toEqual({
      periodId: 'p1',
    });
  });

  it('writes the span — start instant + before companion — at any other key', () => {
    expect(periodSearchWrites('after', period)).toEqual({
      after: new Date('2026-06-01T00:00:00').toISOString(),
      before: new Date('2026-06-30T23:59:59.999').toISOString(),
    });
  });

  it('clears the scoped key and before in both modes', () => {
    expect(periodSearchWrites('periodId', null)).toEqual({
      periodId: undefined,
      before: undefined,
    });
    expect(periodSearchWrites('after', null)).toEqual({
      after: undefined,
      before: undefined,
    });
  });
});

describe('scheduleCascadeWrites (OMS-REG-RPT-10.35)', () => {
  it('a program pick wipes everything downstream', () => {
    expect(scheduleCascadeWrites.program('prog-1')).toEqual({
      programId: 'prog-1',
      scheduleId: undefined,
      periodId: undefined,
      after: undefined,
      before: undefined,
    });
  });

  it('a schedule pick wipes the period and dates', () => {
    expect(scheduleCascadeWrites.schedule('sched-1')).toEqual({
      scheduleId: 'sched-1',
      periodId: undefined,
      after: undefined,
      before: undefined,
    });
  });

  it('a period pick fills the day-widened date bounds', () => {
    expect(
      scheduleCascadeWrites.period({
        id: 'p1',
        startDate: '2026-04-01',
        endDate: '2026-06-30',
      })
    ).toEqual({
      periodId: 'p1',
      after: new Date('2026-04-01T00:00:00').toISOString(),
      before: new Date('2026-06-30T23:59:59.999').toISOString(),
    });
  });

  it('clearing the period removes id and both bounds', () => {
    expect(scheduleCascadeWrites.period(null)).toEqual({
      periodId: undefined,
      after: undefined,
      before: undefined,
    });
  });
});

describe('instantToLocalDate', () => {
  it('round-trips a day-start instant back to its calendar date', () => {
    const instant = new Date('2026-06-01T00:00:00').toISOString();
    expect(instantToLocalDate(instant)).toBe('2026-06-01');
  });

  it('returns empty for absent or garbled values', () => {
    expect(instantToLocalDate(undefined)).toBe('');
    expect(instantToLocalDate('')).toBe('');
    expect(instantToLocalDate('not-a-date')).toBe('');
  });
});

// The customer-returns shape (OMS-REG-RPT-10.40): date-time properties whose
// elements ask for date-only entry, end-of-day widening on the "to" bound,
// no-future, and live sibling min/max scope refs — the exact options the
// standard shipments / returns / adjustments / encounters schemas carry.
const dateOptionsSchema = {
  jsonSchema: {
    type: 'object',
    properties: {
      after: { type: 'string', format: 'date-time' },
      before: { type: 'string', format: 'date-time' },
      plainDay: { type: 'string', format: 'date' },
    },
  },
  uiSchema: {
    elements: [
      {
        type: 'Control',
        scope: '#/properties/after',
        label: 'From date',
        options: {
          dateOnly: true,
          disableFuture: true,
          max: '#/properties/before',
        },
      },
      {
        type: 'Control',
        scope: '#/properties/before',
        label: 'To date',
        options: {
          dateOnly: true,
          disableFuture: true,
          min: '#/properties/after',
          dateAsEndOfDay: true,
        },
      },
      { type: 'Control', scope: '#/properties/plainDay', label: 'Plain' },
    ],
  },
};

describe('date options (OMS-REG-RPT-10.40)', () => {
  const fields = parseArgumentSchema(dateOptionsSchema);
  const dateByKey = (key: string) => {
    const field = byKey(fields, key);
    if (field.kind !== 'date') throw new Error('expected date');
    return field;
  };
  const after = dateByKey('after');
  const before = dateByKey('before');
  const plain = dateByKey('plainDay');

  it('parses dateOnly / dateAsEndOfDay / disableFuture / sibling bound refs', () => {
    expect(after).toMatchObject({
      dateTime: true,
      dateOnly: true,
      dateAsEndOfDay: false,
      disableFuture: true,
      minKey: undefined,
      maxKey: 'before',
    });
    expect(before).toMatchObject({
      dateTime: true,
      dateOnly: true,
      dateAsEndOfDay: true,
      disableFuture: true,
      minKey: 'after',
      maxKey: undefined,
    });
  });

  it('defaults every option off for an element without them', () => {
    expect(plain).toMatchObject({
      dateTime: false,
      dateOnly: false,
      monthOnly: false,
      dateAsEndOfDay: false,
      disableFuture: false,
      minKey: undefined,
      maxKey: undefined,
    });
  });

  it('widens a picked day to a start-of-day instant', () => {
    expect(dateArgumentValue(after, '2026-06-01')).toBe(
      new Date('2026-06-01T00:00:00').toISOString()
    );
  });

  it('widens the end-of-day field to the inclusive last instant', () => {
    expect(dateArgumentValue(before, '2026-06-30')).toBe(
      new Date('2026-06-30T23:59:59.999').toISOString()
    );
  });

  it('passes a plain date field value through as the calendar day', () => {
    expect(dateArgumentValue(plain, '2026-06-01')).toBe('2026-06-01');
  });

  it('reads a stored instant back as the local day it fell on', () => {
    const stored = new Date('2026-06-30T23:59:59.999').toISOString();
    expect(dateArgumentDay(stored)).toBe('2026-06-30');
    expect(dateArgumentDay('2026-06-01')).toBe('2026-06-01');
    expect(dateArgumentDay(undefined)).toBe('');
  });

  it('resolves the max bound live from the sibling instant value', () => {
    const values = {
      before: new Date('2026-06-15T23:59:59.999').toISOString(),
    };
    expect(dateFieldBounds(after, values, '2026-07-27')).toEqual({
      max: '2026-06-15',
    });
  });

  it('tightens the ceiling to today when the sibling bound is later', () => {
    const values = {
      before: new Date('2026-12-31T23:59:59.999').toISOString(),
    };
    expect(dateFieldBounds(after, values, '2026-07-27')).toEqual({
      max: '2026-07-27',
    });
  });

  it('caps at today with no sibling bound set (disableFuture)', () => {
    expect(dateFieldBounds(after, {}, '2026-07-27')).toEqual({
      max: '2026-07-27',
    });
  });

  it('resolves the min bound from the sibling start instant', () => {
    const values = { after: new Date('2026-06-01T00:00:00').toISOString() };
    expect(dateFieldBounds(before, values, '2026-07-27')).toEqual({
      min: '2026-06-01',
      max: '2026-07-27',
    });
  });

  it('flags a future day when the element disallows it', () => {
    const values = {
      after: new Date('2026-08-01T00:00:00').toISOString(),
    };
    expect(dateFieldViolation(after, values, '2026-07-27')).toBe('future');
  });

  it('flags a day past the sibling max', () => {
    const values = {
      after: new Date('2026-06-20T00:00:00').toISOString(),
      before: new Date('2026-06-15T23:59:59.999').toISOString(),
    };
    expect(dateFieldViolation(after, values, '2026-07-27')).toBe('max');
  });

  it('flags a day before the sibling min', () => {
    const values = {
      after: new Date('2026-06-20T00:00:00').toISOString(),
      before: new Date('2026-06-15T23:59:59.999').toISOString(),
    };
    expect(dateFieldViolation(before, values, '2026-07-27')).toBe('min');
  });

  it('reports no violation for an in-range or empty value', () => {
    const values = {
      after: new Date('2026-06-10T00:00:00').toISOString(),
      before: new Date('2026-06-15T23:59:59.999').toISOString(),
    };
    expect(dateFieldViolation(after, values, '2026-07-27')).toBeUndefined();
    expect(dateFieldViolation(before, values, '2026-07-27')).toBeUndefined();
    expect(dateFieldViolation(after, {}, '2026-07-27')).toBeUndefined();
  });
});

// A month-only field with sibling bounds (OMS-REG-RPT-10.44): the bounds
// compare by month — a month holding any in-range day is in range, so a
// sibling bound falling mid-month doesn't reject the month's 1st — the same
// rule the picker grid and DateField's typed path apply.
const monthOptionsSchema = {
  jsonSchema: {
    type: 'object',
    properties: {
      month: { type: 'string', format: 'date-time' },
      start: { type: 'string', format: 'date-time' },
    },
  },
  uiSchema: {
    elements: [
      {
        type: 'Control',
        scope: '#/properties/month',
        label: 'Month',
        options: {
          monthOnly: true,
          min: '#/properties/start',
          disableFuture: true,
        },
      },
    ],
  },
};

describe('month options (OMS-REG-RPT-10.44)', () => {
  const fields = parseArgumentSchema(monthOptionsSchema);
  const month = byKey(fields, 'month');
  if (month.kind !== 'date') throw new Error('expected date');
  // Device-local midnights, so the instant reads back as the same day.
  const at = (monthIndex: number, day: number) =>
    new Date(2026, monthIndex, day).toISOString();

  it('accepts the month holding a mid-month min bound', () => {
    // min = 15 Oct; the submitted 1 Oct is in range by month.
    const values = { month: at(9, 1), start: at(9, 15) };
    expect(dateFieldViolation(month, values, '2026-11-03')).toBeUndefined();
  });

  it('accepts the month holding a mid-month max bound', () => {
    // The value is the 1st; the max sibling falls on the 3rd — same month.
    const values = { month: at(10, 1), start: at(10, 3) };
    expect(dateFieldViolation(month, values, '2026-11-03')).toBeUndefined();
  });

  it('flags a month before the min bound', () => {
    const values = { month: at(8, 1), start: at(9, 15) };
    expect(dateFieldViolation(month, values, '2026-11-03')).toBe('min');
  });

  it('accepts the current month against a today ceiling', () => {
    // disableFuture caps at today = 3 Nov; the 1 Nov value is that month.
    const values = { start: undefined, month: at(10, 1) };
    expect(dateFieldViolation(month, values, '2026-11-03')).toBeUndefined();
  });

  it('flags a month after today when future days are disallowed', () => {
    const values = { start: undefined, month: at(11, 1) };
    expect(dateFieldViolation(month, values, '2026-11-03')).toBe('future');
  });
});

describe('read-only marking — both wire homes (OMS-REG-RPT-10.11)', () => {
  // stock-status / item-usage mark read-only on the uiSchema element
  // (options.readonly, lowercase); expiring-items uses the jsonSchema property
  // keyword (readOnly). Both must render disabled-but-submitted.
  const schema = {
    jsonSchema: {
      type: 'object',
      properties: {
        viaProperty: { type: 'number', readOnly: true },
        viaOptions: { type: 'number' },
        editable: { type: 'number' },
      },
    },
    uiSchema: {
      elements: [
        { type: 'Control', scope: '#/properties/viaProperty', label: 'A' },
        {
          type: 'Control',
          scope: '#/properties/viaOptions',
          label: 'B',
          options: { readonly: true },
        },
        { type: 'Control', scope: '#/properties/editable', label: 'C' },
      ],
    },
  };
  const fields = parseArgumentSchema(schema);

  it('reads the jsonSchema readOnly keyword', () => {
    expect(byKey(fields, 'viaProperty')).toMatchObject({ readOnly: true });
  });

  it('reads the uiSchema options.readonly flag', () => {
    expect(byKey(fields, 'viaOptions')).toMatchObject({ readOnly: true });
  });

  it('leaves unmarked fields editable', () => {
    expect(byKey(fields, 'editable')).toMatchObject({ readOnly: false });
  });
});

describe('store list (OMS-REG-RPT-10.49, .50)', () => {
  it('maps MultiStoreSearch to the store-list picker, keeping required', () => {
    const parsed = parseArgumentSchema({
      jsonSchema: {
        properties: { storeIds: { type: 'string' } },
        required: ['storeIds'],
      },
      uiSchema: {
        elements: [
          {
            type: 'MultiStoreSearch',
            scope: '#/properties/storeIds',
            label: 'Stores',
          },
        ],
      },
    });
    expect(parsed).toEqual([
      {
        kind: 'storeList',
        key: 'storeIds',
        label: 'Stores',
        nullable: false,
        required: true,
      },
    ]);
  });

  it('writes the picked ids as one JSON list in text, in pick order', () => {
    expect(storeListValue(['store-b', 'store-a'])).toBe(
      '["store-b","store-a"]'
    );
  });

  it('writes no value once every store is removed', () => {
    expect(storeListValue([])).toBeUndefined();
  });

  it('reads a written value back to the same ids', () => {
    expect(storeListIds(storeListValue(['store-b', 'store-a']))).toEqual([
      'store-b',
      'store-a',
    ]);
  });

  it('reads an absent, garbled or non-list value as no stores', () => {
    expect(storeListIds(undefined)).toEqual([]);
    expect(storeListIds('')).toEqual([]);
    expect(storeListIds('not json')).toEqual([]);
    expect(storeListIds('{"id":"a"}')).toEqual([]);
    expect(storeListIds('["a", 1]')).toEqual([]);
  });

  it('submits the list as its text, and omits the key with no store', () => {
    const fields = parseArgumentSchema({
      jsonSchema: { properties: { storeIds: { type: 'string' } } },
      uiSchema: {
        elements: [
          {
            type: 'MultiStoreSearch',
            scope: '#/properties/storeIds',
            label: 'Stores',
          },
        ],
      },
    });
    expect(
      cleanArguments(fields, { storeIds: storeListValue(['a', 'b']) })
    ).toEqual({ storeIds: '["a","b"]' });
    expect(cleanArguments(fields, { storeIds: storeListValue([]) })).toEqual(
      {}
    );
  });
});
