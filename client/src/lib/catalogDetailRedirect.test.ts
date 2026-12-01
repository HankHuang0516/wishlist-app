import { describe, expect, it } from 'vitest';
import { catalogDetailRedirect, isLegacyExplore } from './discovery';
const id = '11111111-1111-4111-8111-111111111111';
describe('the catalogue detail query of an old gift email', () => {
  it('names the product page for exactly the two shapes the catalogue wrote', () => {
    expect(catalogDetailRedirect('?view=source-leads&source=' + id + '&presentation=1&photos=2&approximate=1&unlocated=1')).toBe('/products/source/' + id);
    expect(catalogDetailRedirect('?view=source-leads&source=' + id)).toBe('/products/source/' + id);
    expect(catalogDetailRedirect('?view=external&external=' + id)).toBe('/products/external/' + id);
  });
  it('leaves every other explore address to the explore pages', () => {
    for (const s of ['', '?view=list', '?view=map&source=' + id, '?view=source-leads&source=not-an-id', '?view=source-leads&source=' + id + '&wish=3',
      '?view=source-leads&source=' + id + '&source=' + id, '?view=external&external=' + id + '&q=x', '?main=gifts', '?source=source'])
      expect(catalogDetailRedirect(s)).toBeNull();
    expect(isLegacyExplore('?view=list')).toBe(true);
  });
});
