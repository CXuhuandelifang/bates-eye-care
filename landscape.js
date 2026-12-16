/* One deterministic ink landscape for both the timer and the full-screen guide.
   Render on resize only. Heights use a 900 x 250 design grid. */
function paintLandscape(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(canvas.width / 900, canvas.height / 250);
  const aspect = 900 * h / (250 * w);
  let seed = 78383;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function wash(y1, y2, ...colors) {
    const gradient = ctx.createLinearGradient(0, y1, 0, y2);
    colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c));
    return gradient;
  }
  function line(x, y, ex, ey, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  function blob(x, y, rx, ry, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.fillStyle = wash(0, 250, '#dcece4', '#faf4df', '#e0ebe1', '#bcd9d1');
  ctx.fillRect(0, 0, 900, 250);
  blob(617, 65, 29 * aspect, 29, wash(36, 95, '#ed956c', '#fac396'));
  for (let i = 0; i < 55; i++)
    blob(440 + random() * 420, 66 + random() * 60, random() * 74, random() * 2, '#fffde923');

  function pine(x, y, height, color) {
    const lean = (random() - .5) * height * .1;
    line(x, y, x + lean, y - height, color, height * .024);
    for (let n = 1; n <= 17; n++) {
      const f = n / 21;
      const cx = x + lean * (1 - f), cy = y - height * (1 - f);
      for (const sign of [-1, 1]) {
        const length = (.04 + random() * .15) * height * Math.sqrt(f) * sign;
        const tip = cy + length * sign * (.2 + random() * .4);
        line(cx, cy, cx + length, tip, color, height * .015);
        for (let k = 0; k < 7; k++) {
          const r = random();
          const px = cx + length * r, py = cy + (tip - cy) * r;
          line(px, py, px + sign * height * random() * .06, py - height * random() * .077, color, height * .019);
        }
      }
    }
  }

  // Successive subdivisions give each shore a broken, brush-like silhouette.
  function ridge(points, base, top, bottom, rough, trees = 0) {
    const path = [];
    function divide(a, b) {
      if (b[0] - a[0] < 1) { path.push(a); return; }
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 +
        (random() - .5) * rough * Math.pow(b[0] - a[0], .72)];
      divide(a, mid);
      divide(mid, b);
    }
    points.slice(1).forEach((b, i) => divide(points[i], b));
    ctx.beginPath();
    ctx.moveTo(points[0][0], base);
    for (const [x, y] of path) ctx.lineTo(x, y);
    ctx.lineTo(points.at(-1)[0], base);
    ctx.fillStyle = wash(Math.min(...points.map(p => p[1])), base, top, bottom);
    ctx.fill();
    for (const [x, y] of path) {
      if (trees && random() < .20) pine(x, y + 1, random() * trees + 1, top);
      if (random() < .4) line(x, y, x - random() * 12, y + random() * (base - y), '#ffffff0d', 1.5);
    }
  }
  ridge([[209,160],[334,109],[365,116],[431,83],[453,90],[477,76],[554,117],[643,84],[697,97],[767,42],[840,75],[901,20]],165,'#a9c6bc','#eef1e4',1);
  ridge([[282,162],[414,135],[466,110],[503,126],[587,97],[609,119],[662,113],[735,82],[779,96],[864,47],[901,69]],166,'#78a99f','#e3eee4',.8);
  ridge([[251,148],[364,85],[397,112],[414,110],[519,153],[568,161]],170,'#78aa99','#d4e6db',.75,4);
  ridge([[518,169],[639,142],[702,117],[742,127],[789,89],[827,93],[905,55]],171,'#51877b','#c9e2d6',.8,6);
  ridge([[169,176],[295,124],[335,122],[383,148],[416,146],[510,175]],177,'#508776','#a5cbbf',.65,8);
  ctx.fillStyle = wash(170, 250, '#e1eee2','#b4d6ce');
  ctx.fillRect(0, 170, 900, 80);
  for (let i = 0; i < 600; i++) {
    const x = 225 + random() * 675, y = 170 + random() * 82;
    blob(x, y, random() * 23, .12 + random() * .45, random() > .4 ? '#ffffff61' : '#58988925');
    if (i % 4 === 0) blob(617 + (random() - .5) * 70, y, random() * 10, .65, '#fff6d588');
  }
  ridge([[604,177],[671,163],[696,159],[756,129],[811,135],[902,86]],179,'#356e63','#8eb7a8',.54,10);
  ridge([[697,192],[756,175],[803,148],[876,153],[902,133]],193,'#2c6256','#638f82',.5,16);
  // Fishing skiff, passenger and pole.
  ctx.fillStyle = '#274f46';
  ctx.fill(new Path2D('M510 204q24 4 51-1l-7 6h-35Z M530 201q9-17 19 0v4h-19Z M522 196l3-2 3 10h-7Z M519 194l5-4 5 4Z'));
  line(520, 196, 538, 214, '#31584b', 1);
  blob(537, 212, 26, 1, '#48766867');
  blob(539, 215, 18, .6, '#48766844');
  // Swallows
  for (const [x, y, size] of [[487,54,1],[512,43,.76],[529,60,.57],[465,65,.5]]) {
    ctx.save();
    ctx.translate(x,y); ctx.scale(size,size);
    ctx.fill(new Path2D('M-12-4Q-4-5 0 0Q3-7 13-7Q4-5 1 3L-2 2Q-6-3-12-4Z'));
    ctx.restore();
  }
  ridge([[635,251],[736,229],[772,210],[826,198],[881,173],[902,168]],254,'#23594e','#174c43',.64,18);
  for (const [x,y,height] of [[810,208,53],[834,200,81],[856,195,59],[876,187,119],[892,189,88],[783,218,33],[747,232,27]]) {
    pine(x,y,height,'#1d554a');
  }
  // Subtle paper grain.
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.data.length; i += 4) {
    const noise = (random() - .5) * 10;
    for (let c = 0; c < 3; c++) data.data[i + c] += noise;
  }
  ctx.putImageData(data, 0, 0);
}
const panorama = document.querySelector('.landscape canvas');
if (panorama) new ResizeObserver(() => paintLandscape(panorama)).observe(panorama);
