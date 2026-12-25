import { expect, it } from 'vitest';
import cases from '../../../shared/source-description-cases.json';
import { sourceDescription } from '../../shared/sourceDescription';

// The same cases as the website and the share preview.
it.each(cases.shown)('leaves out the collector’s own notes: $stored', ({ stored, shown }) => expect(sourceDescription(stored)).toBe(shown));
it.each(cases.unchanged)('keeps the item’s own words: %s', text => expect(sourceDescription(text)).toBe(text));
