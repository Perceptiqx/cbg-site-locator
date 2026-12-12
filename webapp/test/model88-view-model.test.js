import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { economics } from '../src/engine.js';
import { moneyWhatIf } from '../src/ui/what-if.js';
import { sharedSitePoint, siteLink } from '../src/panel-navigation.js';
import {
  shellTopBarHTML, tabsHTML, decisionHTML, ledgerHTML, moneyHTML, siteHTML, todoHTML, workingsHTML,
} from '../src/ui/screens.js';
import {
  analysisViewModel,
  priceToProfitReconciles,
  priceToProfitRows,
  todoItems,
} from '../src/ui/view-model.js';

function pinALive() {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  return {
    place: { name: 'Penuganchiprolu', state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [{ d: 2, name: 'SS', voltages_kv: [33] }] },
    soil: {},
  };
}

function pinAAnalysis() {
  return {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
}

test('price-to-profit rows sum to margin within ₹0.01 for Pin A', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, pinALive(), pinAAnalysis(), null, {});
  const C = A.basisEconomics || A.economics;
  assert.ok(Number.isFinite(C.marginKg), 'expected finite margin');
  const check = priceToProfitReconciles(C, 0.01);
  assert.equal(check.ok, true, `sum ${check.sumKg} vs margin ${check.marginKg} (Δ ${check.delta})`);
  const { rows } = priceToProfitRows(C);
  assert.ok(rows.some(r => r.id === 'gasPrice'));
  assert.ok(rows.some(r => r.kind === 'cost'));
});

test('analysisViewModel exposes Decision/Money/Site/To-do/Workings fields without HTML', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, pinALive(), pinAAnalysis(), null, {});
  const vm = analysisViewModel(A, { place: pinALive().place });
  assert.equal(vm.shell.plantSizeLabel, 'tonnes gas / day');
  assert.equal(vm.shell.tpd, 15);
  assert.ok(vm.decision.band?.id);
  assert.ok(vm.money.band?.id);
  assert.ok(Array.isArray(vm.money.priceToProfit.rows));
  assert.ok(vm.site.parts.length === 5);
  assert.ok(Array.isArray(vm.todo.items));
  assert.ok(vm.workings.scoreBuild.length === 5);
  assert.equal(typeof vm.decision.headline, 'string');
  // No HTML leaked into view-model strings that look like tags
  const blob = JSON.stringify(vm);
  assert.equal(/<\/?[a-z][\s\S]*>/i.test(blob), false);
});

test('todoItems only include unresolved verify rows', () => {
  const items = todoItems({
    decision: {
      verify: [
        { k: 'tapoff', bad: true, text: 'Confirm commercial terms with GAIL.' },
        { k: 'water', bad: false, text: 'Water ok' },
      ],
    },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'verify:tapoff');
});

test('grouped ledger (including displayed paise) reconciles for each route, route mix and zero incentive', () => {
  for (const [mode, state, portfolio] of [['trunk', 'Andhra Pradesh'], ['cascade', 'Telangana'], ['cgd', 'Andhra Pradesh'], ['trunk', 'Andhra Pradesh', true]]) {
    const live = pinALive();
    live.place.state = state;
    const input = {
      deliveryMode: mode, route: portfolio ? 'best' : mode, manualOverrides: { deliveryMode: true },
      routeWeights: portfolio ? { cascade: 1, trunk: 1 } : {}, evidence: { offtake: !portfolio },
    };
    const A = evaluateSite(input, live, pinAAnalysis());
    const C = A.basisEconomics;
    assert.equal(A.basisRoute, portfolio ? 'portfolio' : mode);
    const p = priceToProfitRows(C, A.basisInputs);
    assert.deepEqual(p.rows.map(r => r.id), ['gasPrice', 'feedstock', 'electricity', 'staff', 'waterFinance', 'delivery', 'capital', 'fomSales', 'stateCredit']);
    assert.ok(Math.abs(p.sumKg - C.marginKg) < 0.000001);
    assert.equal(p.rows.reduce((n, r) => n + Math.round(100 * r.displayKg), 0), Math.round(100 * p.total.valueKg));
    if (!portfolio) assert.equal(p.rows[5].valueKg, -C.breakdown.cash.delivery);
    if (state === 'Telangana') assert.equal(p.rows.at(-1).valueKg, 0);
  }
});

test('five screens keep copy plain, bind real engine output, escape source text and expose the existing tools', () => {
  const live = pinALive(), A = evaluateSite({ tpd: 15 }, live, pinAAnalysis(), null, { withSensitivity: true });
  const place = { ...live.place, village: 'Town <unsafe>' };
  const vm = analysisViewModel(A, { place, progress: { settled: 7, total: 11, gaps: 2 }, confirmations: { 'verify:feedstock': { done: true, proofName: 'contract.pdf' } } });
  const bar = shellTopBarHTML(vm), tabs = tabsHTML('money', vm.todo.openCount);
  assert.match(bar, /Town &lt;unsafe&gt; · 16\.8834, 80\.2495/);
  assert.doesNotMatch(bar, /Site actions/);
  assert.match(bar, /m88-export-menu/);
  assert.match(tabs, /data-m88-tab="money" aria-current="page"/);
  const bags = Object.fromEntries(['gas', 'grass', 'water', 'power', 'plot', 'assumptions', 'monitoring', 'confirmations', 'ai', 'sources'].map(k => [k, `<table data-preserved="${k}"></table>`]));
  const decision = decisionHTML(vm, A), money = moneyHTML(vm, A), site = siteHTML(vm, A, bags), todo = todoHTML(vm, A);
  for (const html of [money, site, todo]) {
    const text = html.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /\b(p10|p90|TPD|modelled|estimate|calibration|DSCR|IRR|NaN|undefined)\b|Model 8\.|competingSupplyPct|ham\/yr|never pass|\bGA \d/i);
  }
  // Decision may show status chips Confirmed/Mapped/Estimate (UI 9.2) but still bans internal jargon.
  {
    const text = decision.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /\b(p10|p90|TPD|modelled|calibration|DSCR|IRR|NaN|undefined)\b|Model 8\.|competingSupplyPct|ham\/yr|never pass|\bGA \d/i);
  }
  assert.match(decision, /data-feature="decision-gauges"/);
  assert.equal((decision.match(/class="m88-card m88-tile"/g) || []).length, 8);
  assert.match(ledgerHTML(vm, A), /Score ledger/);
  assert.equal((money.match(/class="m88-flow-row /g) || []).length, 10);
  assert.equal((money.match(/data-m88-whatif=/g) || []).length, 5);
  assert.equal((money.match(/data-k=/g) || []).length, 8);
  assert.match(money, new RegExp(`₹${vm.money.marginKg.toFixed(2)}`));
  const changed = moneyHTML(vm, A, { price: -10, result: { marginKg: -3.2, yearlyProfitCr: -1.4 } });
  assert.match(changed, /−₹3\.2/);
  assert.match(changed, /Loss-making\. Sales would not cover all costs\./);
  for (const k of ['gas', 'grass', 'water', 'power', 'plot']) assert.ok(site.includes(bags[k]));
  assert.match(todo, /data-m88-todo="verify:feedstock"[^>]+ checked/);
  assert.match(todo, /contract\.pdf/);
  const w = workingsHTML(vm, A, bags);
  assert.match(w, /7 of 11 sources checked, 2 sources with gaps/);
  for (const k of ['assumptions', 'monitoring', 'confirmations', 'ai', 'sources']) assert.ok(w.includes(bags[k]));
});

test('Money shocks reprice the current route or portfolio without changing the saved inputs', () => {
  for (const routeWeights of [null, {trunk:1,cgd:1,cascade:1}]) {
    const A=evaluateSite({tpd:15,routeWeights},pinALive(),pinAAnalysis()), I=A.basisInputs, C=A.basisEconomics;
    const original=structuredClone(A.inputs);
    const base=moneyWhatIf(A).result;
    assert.ok(Math.abs(base.marginKg-C.marginKg)<0.00001);
    for (const shocks of [{price:-10}, {grass:20}, {power:10}, {inc:false}, {out:75}])
      assert.ok(moneyWhatIf(A,shocks).result.marginKg < base.marginKg, JSON.stringify(shocks));
    if (!routeWeights) {
      const expected=economics({...I,tariff:I.tariff*1.1,demandChargeKvaMonth:I.demandChargeKvaMonth*1.1});
      assert.equal(moneyWhatIf(A,{power:10}).result.marginKg,expected.marginKg);
    }
    const bad=moneyWhatIf(A,{badYear:true});
    assert.equal(bad.result.marginKg,C.downside.badYear.marginKg);
    assert.equal(bad.out,C.downside.badYear.outputAbsUtil*100);
    assert.ok(Math.abs(bad.result.yearlyProfitCr-bad.result.marginKg*I.tpd*1000*I.days*bad.out/100/1e7)<1e-8);
    assert.deepEqual(A.inputs,original);
  }
});

test('shared pin links round-trip coordinates without browser-local details or map state',()=>{
  const pt=[80.249547,16.883371], url=siteLink(pt,'https://atlas.test/atlas/?token=private#v=map');
  assert.deepEqual(sharedSitePoint(url),pt);
  assert.doesNotMatch(url,/private|token|#v=/);
  for(const s of ['','?site=,','?site=abc,80','?site=95,80','?site=10,999'])assert.equal(sharedSitePoint('https://atlas.test/'+s),null);
});

// Optional real-browser layout check; neither the app nor Node CI needs a browser dependency.
test('Pin A: all five screens fit a 1280px workspace and a 400px map dock', { skip: !process.env.CHROME_BIN }, () => {
  const live = pinALive(), A = evaluateSite({ tpd: 15 }, live, pinAAnalysis());
  const vm = analysisViewModel(A, { place: live.place });
  const styles = readFileSync(new URL('../src/ui/model88.css', import.meta.url), 'utf8');
  const components = { decision: decisionHTML, ledger: ledgerHTML, money: moneyHTML, site: siteHTML, todo: todoHTML, workings: workingsHTML };
  const tmp = mkdtempSync(join(tmpdir(), 'atlas-layout-'));
  try {
    const body = [1280, 400].map(width => `<div style="width:${width}px">${Object.entries(components).map(([id, render]) =>
      `<div class="m88-shell" data-width="${width}" data-tab="${id}">${shellTopBarHTML(vm)}${tabsHTML(id, vm.todo.openCount)}${render(vm, A)}</div>`).join('')}</div>`).join('');
    const file = join(tmp, 'screens.html');
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
      <style>body{margin:0}${styles.replace(/^@import[^\n]+/, '')}</style>${body}
      <script>
        const failures = [];
        for (const root of document.querySelectorAll('.m88-shell')) {
          const width = Number(root.dataset.width), tab = root.dataset.tab, cols = el => getComputedStyle(el).gridTemplateColumns.split(' ').length;
          if (root.scrollWidth > width + 1) failures.push(tab + ': overflow at ' + width);
          const tileGrid = root.querySelector('.m88-tiles');
          if (tileGrid && cols(tileGrid) !== (width === 400 ? 1 : 6)) failures.push(tab + ': unexpected tile count at ' + width);
          for (const link of root.querySelectorAll('button,a,summary,input,select')) {
            const target = link.closest('label') || link, box = target.getBoundingClientRect();
            if (box.width && box.height && (box.width < 43.9 || box.height < 43.9)) failures.push(tab + ': short target ' + link.outerHTML.slice(0,100));
          }
          // Wide tables sit in .m88-scroll; To-do swaps to cards under 720px containers.
          const scroll = root.querySelector('.m88-wide, .m88-build')?.parentElement;
          if (width === 400 && scroll) {
            const tableHidden = getComputedStyle(scroll).display === 'none';
            const cards = root.querySelector('.m88-todo-cards');
            const cardsShown = cards && getComputedStyle(cards).display !== 'none' && cards.children.length > 0;
            if (tableHidden && cardsShown) continue;
            if (scroll.clientWidth >= scroll.scrollWidth) failures.push(tab + ': table not scrollable');
          }
        }
        document.body.textContent = 'LAYOUT_RESULT:' + JSON.stringify(failures);
      </script>`);
    const run = spawnSync(process.env.CHROME_BIN, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--disable-background-networking', '--no-first-run', `--user-data-dir=${join(tmp, 'profile')}`, '--window-size=1440,900', '--dump-dom', pathToFileURL(file).href],
    { encoding: 'utf8', timeout: 45000 });
    const result = run.stdout?.match(/<body>LAYOUT_RESULT:(.*?)<\/body>/s)?.[1];
    assert.equal(result, '[]', result || run.stderr?.slice(-500) || run.error?.message);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
