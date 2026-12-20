const theme = document.getElementById('theme');
function syncTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  theme.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
}
syncTheme();
theme.hidden = false;
theme.addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('ka-theme', root.dataset.theme); } catch {}
  syncTheme();
});

const launch = document.getElementById('launch');
const statusLine = document.getElementById('viewer-status');
launch.hidden = false;
launch.addEventListener('click', async () => {
  launch.disabled = true;
  statusLine.textContent = 'Loading the 3D assembly…';
  try {
    const { startViewer } = await import('./viewer.js');
    await startViewer();
    launch.hidden = true;
    statusLine.textContent = '';
  } catch {
    launch.disabled = false;
    launch.textContent = 'Retry 3D view';
    statusLine.textContent = 'The 3D view could not load. You can still explore the airframe drawing below.';
  }
});

const aircraft = {
  quad: { mass: 600, power: 160, battery: 15.4, density: 0.1, areas: [0, 80, 200, 300, 400] },
  glider: { mass: 2500, power: 30, battery: 75, density: 0.04, areas: [0, 1000, 2000, 3000, 4000] }
};
const efficiencies = [0.15, 0.22, 0.28];
const choices = { craft: 'quad', size: 2, grade: 1 };
const size = document.getElementById('size');
const output = id => document.getElementById(id);

function duration(seconds) {
  const total = Math.round(seconds);
  if (total >= 3600) return Math.floor(total / 3600) + 'h ' + Math.floor(total % 3600 / 60) + 'm';
  return Math.floor(total / 60) + 'm ' + String(total % 60).padStart(2, '0') + 's';
}
function updateEstimate() {
  const craft = aircraft[choices.craft];
  const area = craft.areas[choices.size];
  const collected = area / 10000 * 1000 * efficiencies[choices.grade] * 0.8;
  const demand = craft.power * Math.pow(1 + area * craft.density / craft.mass, 1.5);
  const baseline = 3600 * craft.battery / craft.power;
  const areaText = area.toLocaleString('en-US') + ' cm²';
  output('size-name').textContent = areaText;
  size.setAttribute('aria-valuetext', areaText);
  output('t0').textContent = duration(baseline);
  if (collected >= demand) {
    output('t1').textContent = 'Power demand covered';
    output('res').textContent = 'Solar covers power demand';
    output('verdict').textContent = 'At this sunlight level, the model draws no net battery power. It cannot predict how long this sunlight will last.';
    return;
  }
  const estimate = 3600 * craft.battery / (demand - collected);
  const delta = Math.round(Math.abs(estimate - baseline));
  output('t1').textContent = duration(estimate);
  if (delta === 0) {
    output('res').textContent = 'No change';
    output('verdict').textContent = area === 0 ? 'With no panel, both aircraft configurations are identical.' : 'The difference rounds to zero seconds.';
    return;
  }
  const change = delta < 60 ? delta + (delta === 1 ? ' second' : ' seconds') : duration(delta);
  output('res').textContent = change + (estimate > baseline ? ' longer' : ' shorter');
  output('verdict').textContent = estimate > baseline ? 'The panel supplies more power than its extra weight costs.' : 'The panel adds more power demand than it supplies.';
}
for (const group of ['craft', 'grade']) {
  const field = output(group);
  field.addEventListener('click', event => {
    const chosen = event.target.closest('button[data-v]');
    if (!chosen) return;
    choices[group] = group === 'grade' ? Number(chosen.dataset.v) : chosen.dataset.v;
    for (const button of field.querySelectorAll('button')) button.setAttribute('aria-pressed', button === chosen);
    updateEstimate();
  });
}
size.addEventListener('input', () => { choices.size = Number(size.value); updateEstimate(); });
updateEstimate();
