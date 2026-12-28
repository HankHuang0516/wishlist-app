for (var left = Number(SECONDS); left > 0; left -= 5) http.get('http://127.0.0.1:' + HELPER + '/pause?seconds=' + Math.min(5, left));
