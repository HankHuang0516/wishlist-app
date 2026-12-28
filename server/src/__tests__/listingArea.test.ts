import { withListingArea } from '../lib/listingArea';

const sent = (county: string, district: string) => withListingArea({ id: '1', location: { county, district, publicLatitude: 25.01 } });
test('puts an area right without touching the row it was read from', () => {
  const row = { id: '1', location: { county: '柏翠里', district: '板橋區', publicLatitude: 25.01 } };
  expect(withListingArea(row)).toEqual({ id: '1', location: { county: '新北市', district: '板橋區柏翠里', publicLatitude: 25.01 } });
  expect(row.location.county).toBe('柏翠里');
});
test.each([['臺北市', '中山區'], ['河濱公園', '涼亭旁'], ['新北市', '板橋區柏翠里'], ['很'.repeat(28) + '里', '板橋區']])('sends %s %s as written', (county, district) =>
  expect(sent(county, district).location).toMatchObject({ county, district }));
test('a listing without a place stays without one', () => expect(withListingArea({ id: '1', location: null })).toEqual({ id: '1', location: null }));
