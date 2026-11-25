import { describe, expect, it } from 'vitest';
import { labelLead, noticeHeadline, noticeSurface } from './pageNotice';

// The success notice after a status move, as the tenders prototype draws it
// (spec/procurement ui-surface S1 › the page's success message).
describe('the page notice: its first sentence is the headline', () => {
  it('splits "Tender confirmed." from what it means', () => {
    expect(
      noticeHeadline('Tender confirmed. Plan and Items are now locked.')
    ).toEqual({
      lead: 'Tender confirmed.',
      rest: 'Plan and Items are now locked.',
    });
  });

  it('keeps every later sentence in the rest', () => {
    expect(
      noticeHeadline(
        'Tender confirmed. Plan and Items are now locked. Next, send each supplier their quote template, then press Mark as sent.'
      )
    ).toEqual({
      lead: 'Tender confirmed.',
      rest: 'Plan and Items are now locked. Next, send each supplier their quote template, then press Mark as sent.',
    });
  });

  it('makes a one-sentence notice all headline', () => {
    expect(noticeHeadline('Uploaded to Health Supply Hub.')).toEqual({
      lead: 'Uploaded to Health Supply Hub.',
      rest: '',
    });
  });

  it('does not cut at a full stop inside a word or number', () => {
    expect(noticeHeadline('Version 3.5 is out. Update now.').lead).toBe(
      'Version 3.5 is out.'
    );
  });

  it('cuts at a full-width full stop, which has no space after it', () => {
    expect(noticeHeadline('已确认。计划已锁定。')).toEqual({
      lead: '已确认。',
      rest: '计划已锁定。',
    });
  });
});

describe('the page notice sits on the open tab’s own ground', () => {
  it('is on the shade over the panel tabs', () => {
    expect(noticeSurface('plan')).toBe('shaded');
    expect(noticeSurface('summary')).toBe('shaded');
  });

  it('is on white over the table tabs, not in a grey band above them', () => {
    expect(noticeSurface('items')).toBe('white');
    expect(noticeSurface('evaluate')).toBe('white');
  });
});

describe('a notice that opens with a label: the label is its bold lead', () => {
  it('splits "To confirm:" from what is needed', () => {
    expect(labelLead('To confirm: no suppliers added.')).toEqual({
      lead: 'To confirm:',
      rest: 'no suppliers added.',
    });
  });

  it('keeps a space before the colon with the label', () => {
    expect(labelLead('Pour confirmer : aucun fournisseur ajouté.').lead).toBe(
      'Pour confirmer :'
    );
  });

  it('keeps the space before a token that follows the label', () => {
    expect(labelLead('Pour confirmer : remplir ')).toEqual({
      lead: 'Pour confirmer :',
      rest: 'remplir ',
    });
  });

  it('has no lead without a colon', () => {
    expect(labelLead('Nothing to fix.')).toEqual({
      lead: '',
      rest: 'Nothing to fix.',
    });
  });
});
