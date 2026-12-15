import { scamCaseUrlFor, sourceAccount } from '../lib/scamBlacklist';
test('blacklisted Threads accounts map to their case', () => {
  expect(scamCaseUrlFor('https://www.threads.com/@gggd3863/post/ABC')).toContain('#case/f2ae8119');
  expect(scamCaseUrlFor('https://www.threads.net/@loco0150/post/XYZ')).toContain('#case/fe969a2d');
  expect(scamCaseUrlFor('https://www.threads.com/@someoneelse/post/ABC')).toBeNull();
  expect(scamCaseUrlFor('https://www.ruten.com.tw/item/22650372919679/')).toBeNull();
  expect(sourceAccount('not a url')).toBeNull();
});
