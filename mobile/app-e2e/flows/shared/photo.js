// Waits until this part of the screen really shows a photo.
var query = 'left=' + LEFT + '&top=' + TOP + '&right=' + RIGHT + '&bottom=' + BOTTOM, colours = 0;
for (var turn = 0; turn < 40 && colours < 45; turn++) {
  if (turn) http.get('http://127.0.0.1:' + HELPER + '/pause?seconds=2');
  colours = json(http.get('http://127.0.0.1:' + HELPER + '/photo?' + query).body).colours;
}
console.log('photo colours: ' + colours);
if (colours < 45) throw new Error('照片沒有載入（畫面上只有 ' + colours + ' 種顏色）');
