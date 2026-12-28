// Loaded into the isolated server before anything else: the two outside services a product page or a new listing needs
// are answered from here, so a run neither depends on them nor touches them.
const fs = require('node:fs'), path = require('node:path');
const sharp = require(path.join(process.env.E2E_SERVER, 'node_modules/sharp'));
const photos = ['orange-desk-lamp', 'blue-mug'].map(name => path.join(__dirname, `../qa-fixtures/synthetic-used-${name}.png`));
const real = globalThis.fetch, json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input);
  if (url.hostname === '127.0.0.1') return real(input, options);
  if (url.hostname === 'live.staticflickr.com') {
    const number = Number(url.pathname.split('/')[2].split('_')[0]);
    const bytes = await sharp(fs.readFileSync(photos[number % 2])).resize(url.pathname.endsWith('_s.jpg') ? 320 : 1024).jpeg().toBuffer();
    return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(bytes.length) } });
  }
  if (url.hostname === 'nominatim.openstreetmap.org') {
    const place = { lat: '25.0324', lon: '121.5199', display_name: '中正區, 臺北市, 臺灣', address: { suburb: '中正區', city: '臺北市', country: '臺灣' } };
    return json(url.pathname === '/reverse' ? place : [place]);
  }
  throw new Error('An isolated run does not reach ' + url.hostname);
};
