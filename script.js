const MAX_POLYS = 100;
const COLORS = ['#7c6af7','#e8547a','#3ecf8e','#f5a623','#4fc3f7','#ff7043','#b39ddb','#80cbc4','#fff176','#ef9a9a'];

let polys = [];       // Array of { pts:[{x,y}], color, width, name }
let activeIdx = -1;   // Index of currently active polyline (-1 = none)
let mode = 'begin';   // 'begin' | 'move' | 'delete' | 'insert'
let currentColor = COLORS[0];
let currentWidth = 2;
let snapRadius = 12;

// Move state
let moveState = null; // { polyIdx, ptIdx } or null
// Insert state
let insertState = null;
// Drawing state (begin mode)
let drawing = false;

// Undo stack
let undoStack = [];

// ═══════════════════════════════════════════════════
// CANVAS SETUP
// ═══════════════════════════════════════════════════

const wrap = document.getElementById('canvas-wrap');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  canvas.width = wrap.clientWidth;
  canvas.height = wrap.clientHeight;
  draw();
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ═══════════════════════════════════════════════════
// COLOR PALETTE
// ═══════════════════════════════════════════════════

const colorRow = document.getElementById('color-row');
COLORS.forEach((c, i) => {
  const sw = document.createElement('div');
  sw.className = 'color-swatch' + (i === 0 ? ' active' : '');
  sw.style.background = c;
  sw.title = c;
  sw.onclick = () => {
    document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
    sw.classList.add('active');
    currentColor = c;
  };
  colorRow.appendChild(sw);
});

// ═══════════════════════════════════════════════════
// DRAWING
// ═══════════════════════════════════════════════════

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  polys.forEach((poly, pi) => {
    if (poly.pts.length === 0) return;
    const isActive = pi === activeIdx;

    ctx.save();
    ctx.strokeStyle = poly.color;
    ctx.lineWidth = poly.width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (isActive) {
      ctx.shadowColor = poly.color;
      ctx.shadowBlur = 8;
    }

    ctx.beginPath();
    ctx.moveTo(poly.pts[0].x, poly.pts[0].y);
    for (let i = 1; i < poly.pts.length; i++) {
      ctx.lineTo(poly.pts[i].x, poly.pts[i].y);
    }
    ctx.stroke();
    ctx.restore();

    // Draw vertices
    poly.pts.forEach((pt, ptIdx) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isActive ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#fff' : poly.color;
      ctx.fill();
      ctx.strokeStyle = poly.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    });
  });

  // If in move mode and vertex is picked, highlight it
  if (moveState && moveState.waiting === false) {
    const poly = polys[moveState.polyIdx];
    if (poly) {
      const pt = poly.pts[moveState.ptIdx];
      if (pt) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
        ctx.strokeStyle = '#7c6af7';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

// ═══════════════════════════════════════════════════
// NEAREST VERTEX / SEGMENT
// ═══════════════════════════════════════════════════

function nearestVertex(x, y) {
  let best = null, bestDist = Infinity;
  polys.forEach((poly, pi) => {
    poly.pts.forEach((pt, ptIdx) => {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestDist) { bestDist = d; best = { polyIdx: pi, ptIdx }; }
    });
  });
  return bestDist <= snapRadius ? best : null;
}

function nearestSegmentMidpoint(x, y) {
  let best = null, bestDist = Infinity;
  polys.forEach((poly, pi) => {
    for (let i = 0; i < poly.pts.length - 1; i++) {
      const mx = (poly.pts[i].x + poly.pts[i+1].x) / 2;
      const my = (poly.pts[i].y + poly.pts[i+1].y) / 2;
      const d = Math.hypot(mx - x, my - y);
      if (d < bestDist) { bestDist = d; best = { polyIdx: pi, segIdx: i, mx, my }; }
    }
  });
  return bestDist <= snapRadius * 2 ? best : null;
}

// ═══════════════════════════════════════════════════
// CANVAS EVENTS
// ═══════════════════════════════════════════════════

canvas.addEventListener('mousemove', e => {
  const { x, y } = getPos(e);
  document.getElementById('status-coords').textContent = `x:${Math.round(x)} y:${Math.round(y)}`;

  // In move mode, second click awaiting — show ghost
  if (moveState && moveState.waiting === false) {
    const poly = polys[moveState.polyIdx];
    if (poly) {
      poly.pts[moveState.ptIdx] = { x, y };
      draw();
    }
  }
});

canvas.addEventListener('click', e => {
  const { x, y } = getPos(e);

  if (mode === 'begin') {
    handleBegin(x, y);
  } else if (mode === 'move') {
    handleMove(x, y);
  } else if (mode === 'delete') {
    handleDelete(x, y);
  } else if (mode === 'insert') {
    handleInsert(x, y);
  }
  updateUI();
});

canvas.addEventListener('dblclick', e => {
  if (mode === 'begin' && drawing) {
    finishPolyline();
    updateUI();
  }
});

function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

// ═══════════════════════════════════════════════════
// MODE HANDLERS
// ═══════════════════════════════════════════════════

// BEGIN: click to add point, dblclick or Enter to finish
function handleBegin(x, y) {
  if (!drawing) {
    if (polys.length >= MAX_POLYS) { toast('Max 100 polylines reached'); return; }
    saveUndo();
    polys.push({ pts: [{ x, y }], color: currentColor, width: currentWidth, name: `poly_${polys.length + 1}` });
    activeIdx = polys.length - 1;
    drawing = true;
    toast('Polyline started — click to add points, double-click to finish');
  } else {
    polys[activeIdx].pts.push({ x, y });
  }
  draw();
}

function finishPolyline() {
  if (!drawing) return;
  if (polys[activeIdx].pts.length < 2) {
    polys.splice(activeIdx, 1);
    toast('Need at least 2 points — polyline discarded');
  } else {
    toast(`Polyline "${polys[activeIdx].name}" finished (${polys[activeIdx].pts.length} pts)`);
  }
  drawing = false;
  activeIdx = -1;
  draw();
}

// MOVE: first click picks vertex, second click places it
function handleMove(x, y) {
  if (!moveState) {
    const found = nearestVertex(x, y);
    if (!found) { toast('No vertex found nearby'); return; }
    saveUndo();
    moveState = { polyIdx: found.polyIdx, ptIdx: found.ptIdx, waiting: false };
    activeIdx = found.polyIdx;
    toast('Vertex picked — click to place it');
  } else {
    polys[moveState.polyIdx].pts[moveState.ptIdx] = { x, y };
    moveState = null;
    draw();
    toast('Vertex moved');
  }
}

// DELETE: click to delete nearest vertex and reconnect
function handleDelete(x, y) {
  const found = nearestVertex(x, y);
  if (!found) { toast('No vertex found nearby'); return; }
  saveUndo();
  const poly = polys[found.polyIdx];
  if (poly.pts.length <= 2) {
    polys.splice(found.polyIdx, 1);
    toast('Polyline removed (too few vertices after delete)');
    activeIdx = -1;
  } else {
    poly.pts.splice(found.ptIdx, 1);
    toast('Vertex deleted');
  }
  draw();
}

// INSERT: click near segment midpoint to insert a new point there
function handleInsert(x, y) {
  const found = nearestSegmentMidpoint(x, y);
  if (!found) { toast('Click closer to a segment midpoint'); return; }
  saveUndo();
  polys[found.polyIdx].pts.splice(found.segIdx + 1, 0, { x: found.mx, y: found.my });
  toast('Point inserted');
  draw();
}

// ═══════════════════════════════════════════════════
// STROKE WIDTH
// ═══════════════════════════════════════════════════

function updateStrokeWidth(v) {
  currentWidth = +v;
  document.getElementById('sw-val').textContent = v;
  if (activeIdx >= 0) { polys[activeIdx].width = currentWidth; draw(); }
}

// ═══════════════════════════════════════════════════
// MODE SWITCHING
// ═══════════════════════════════════════════════════

function setMode(m) {
  if (drawing) finishPolyline();
  if (moveState) { moveState = null; }
  mode = m;
  canvas.className = `mode-${m}`;
  ['begin','move','delete'].forEach(id => {
    document.getElementById(`btn-${id}`).classList.toggle('active', id === m);
  });
  document.getElementById('status-mode').textContent = m.toUpperCase();
}

function insertPoint() { setMode('insert'); document.getElementById('status-mode').textContent = 'INSERT'; }

// ═══════════════════════════════════════════════════
// REFRESH / CLEAR
// ═══════════════════════════════════════════════════

function refreshCanvas() { draw(); toast('Canvas refreshed'); }

function clearAll() {
  if (!confirm('Clear all polylines?')) return;
  saveUndo();
  polys = []; activeIdx = -1; drawing = false; moveState = null;
  draw(); updateUI(); toast('Canvas cleared');
}

// ═══════════════════════════════════════════════════
// SAVE / LOAD
// ═══════════════════════════════════════════════════

function saveFile() {
  const json = JSON.stringify({ version: 1, polylines: polys }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'polylines.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('Saved to polylines.json');
}

function loadFile() { document.getElementById('file-input').click(); }

function onFileLoad(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const data = JSON.parse(ev.target.result);
      saveUndo();
      polys = data.polylines || [];
      activeIdx = -1; drawing = false; moveState = null;
      draw(); updateUI();
      toast(`Loaded ${polys.length} polylines`);
    } catch { toast('Error: invalid JSON file'); }
  };
  reader.readAsText(file);
  e.target.value = '';
}

// ═══════════════════════════════════════════════════
// UNDO
// ═══════════════════════════════════════════════════

function saveUndo() { undoStack.push(JSON.stringify(polys)); if (undoStack.length > 50) undoStack.shift(); }

function undo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  polys = JSON.parse(undoStack.pop());
  activeIdx = -1; drawing = false; moveState = null;
  draw(); updateUI(); toast('Undone');
}

// ═══════════════════════════════════════════════════
// UI UPDATES
// ═══════════════════════════════════════════════════

function updateUI() {
  document.getElementById('status-polys').textContent = polys.length;
  const totalVerts = polys.reduce((s, p) => s + p.pts.length, 0);
  document.getElementById('status-verts').textContent = totalVerts;
  document.getElementById('status-active').textContent = activeIdx >= 0 ? polys[activeIdx]?.name || activeIdx : 'none';

  const list = document.getElementById('poly-list');
  list.innerHTML = '';
  polys.forEach((poly, pi) => {
    const item = document.createElement('div');
    item.className = 'polyline-item' + (pi === activeIdx ? ' selected' : '');
    item.innerHTML = `
      <div class="poly-dot" style="background:${poly.color}"></div>
      <div class="poly-name">${poly.name}</div>
      <div class="poly-pts">${poly.pts.length}pt</div>
      <button class="poly-del" onclick="deletePolyline(${pi},event)" title="Delete">✕</button>
    `;
    item.addEventListener('click', () => { activeIdx = pi; draw(); updateUI(); });
    list.appendChild(item);
  });
}

function deletePolyline(idx, e) {
  e.stopPropagation();
  saveUndo();
  polys.splice(idx, 1);
  if (activeIdx === idx) activeIdx = -1;
  else if (activeIdx > idx) activeIdx--;
  draw(); updateUI();
  toast('Polyline deleted');
}

// ═══════════════════════════════════════════════════
// KEYBOARD SHORTCUTS
// ═══════════════════════════════════════════════════

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  switch (e.key.toLowerCase()) {
    case 'b': setMode('begin'); break;
    case 'm': setMode('move'); break;
    case 'd': setMode('delete'); break;
    case 'i': insertPoint(); break;
    case 'r': refreshCanvas(); break;
    case 's': if (e.ctrlKey || e.metaKey) { e.preventDefault(); saveFile(); } else saveFile(); break;
    case 'l': loadFile(); break;
    case 'z': if (e.ctrlKey || e.metaKey) { e.preventDefault(); undo(); } break;
    case 'escape': if (drawing) finishPolyline(); moveState = null; updateUI(); break;
    case 'enter': if (drawing) { finishPolyline(); updateUI(); } break;
    case 'delete': case 'backspace':
      if (activeIdx >= 0) { saveUndo(); polys.splice(activeIdx, 1); activeIdx = -1; draw(); updateUI(); toast('Polyline deleted'); }
      break;
  }
});

// ═══════════════════════════════════════════════════
// TOAST
// ═══════════════════════════════════════════════════

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

// ═══════════════════════════════════════════════════
// HELP MODAL
// ═══════════════════════════════════════════════════

function showHelp() { document.getElementById('help-modal').classList.add('show'); }
function hideHelp() { document.getElementById('help-modal').classList.remove('show'); }

// ═══════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════

setMode('begin');
updateUI();
toast('Welcome — press B to begin drawing a polyline');