import { normalizeHeader, tidyPhone, tidyUrl, tidyZip, toIsoDate, yesNo } from './spreadsheet';
import { namesAgree } from '../fairgrounds/fairground-import.service';

describe('namesAgree (is a nearby fairground the same one?)', () => {
  it('matches names that share a distinctive word', () => {
    expect(namesAgree('Arizona State Fairgrounds', 'Arizona State Fair')).toBe(true);
    expect(namesAgree('Indiana State Fairgrounds & Event Center', 'Indiana State Fair')).toBe(true);
  });

  it('does not match different fairgrounds that only share generic words', () => {
    expect(namesAgree('Test Fairgrond', 'Example County Fairgrounds')).toBe(false);
    expect(namesAgree('Maricopa County Fairgrounds', 'Arizona State Fair')).toBe(false);
    expect(namesAgree('County Fairgrounds', 'State Fair')).toBe(false);
  });
});

describe('spreadsheet helpers', () => {
  it('matches headers regardless of case, spacing and asterisks', () => {
    expect(normalizeHeader('Park Name *')).toBe(normalizeHeader('park_name'));
    expect(normalizeHeader('Length (ft)')).toBe('lengthft');
  });

  it('reads dates the way Excel hands them over', () => {
    expect(toIsoDate('2027-07-14')).toBe('2027-07-14');
    expect(toIsoDate('7/14/2027')).toBe('2027-07-14');
    expect(toIsoDate('7/4/27')).toBe('2027-07-04');
    // Excel's serial number for 2027-07-14.
    expect(toIsoDate('46582')).toBe('2027-07-14');
    expect(toIsoDate('2027-02-30')).toBeNull();
    expect(toIsoDate('next summer')).toBeNull();
    expect(toIsoDate('')).toBeNull();
  });

  it('formats 10-digit phones and keeps anything else as typed', () => {
    expect(tidyPhone('2083662964')).toBe('(208) 366-2964');
    expect(tidyPhone('1-208-366-2964')).toBe('(208) 366-2964');
    expect(tidyPhone('(800) 5453247')).toBe('(800) 545-3247');
    expect(tidyPhone('555-0100')).toBe('555-0100');
  });

  it('restores ZIP leading zeros Excel dropped', () => {
    expect(tidyZip('2134')).toBe('02134');
    expect(tidyZip('53704')).toBe('53704');
    expect(tidyZip('5370')).toBe('05370');
    expect(tidyZip('abc')).toBeNull();
  });

  it('adds https to bare domains and rejects junk', () => {
    expect(tidyUrl('jaspercofair.com')).toBe('https://jaspercofair.com/');
    expect(tidyUrl('not a link')).toBeNull();
  });

  it('reads yes/no loosely and leaves blanks alone', () => {
    expect(yesNo('Yes')).toBe(true);
    expect(yesNo('n')).toBe(false);
    expect(yesNo('')).toBeNull();
    expect(yesNo('maybe')).toBeNull();
  });
});
