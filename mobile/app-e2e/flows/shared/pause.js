// Before every page of the published site: a rest, and then until little is left of the last page's requests.
for (var left = Number(SECONDS); left > 0; left -= 5) http.get('http://127.0.0.1:' + HELPER + '/pause?seconds=' + Math.min(5, left));
for (var turn = 0; turn < 36 && !json(http.get('http://127.0.0.1:' + HELPER + '/pause?seconds=5').body).quiet; turn++);
