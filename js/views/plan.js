/**
 * js/views/plan.js
 * Bütçe Planı — ihtiyaç / istek / birikim dağılımı, düzenlenebilir plan tablosu,
 * haftalık limit takibi, geçen ay (gerçek) ile plan karşılaştırması, gelir senaryoları,
 * "birikimi ilk gün ayır" hatırlatması ve varsayım / açık soru listesi.
 *
 * Tüm veriler yalnızca bu cihazdaki tarayıcıda (localStorage kasası) tutulur.
 * Bu görünüm hiçbir ağ isteği yapmaz.
 */

import {
  getState,
  getSelectedMonth,
  getCurrentMonthStr,
  getLocalDateStr,
  getMonthDays,
  getTereaMonthStats,
  updatePlan,
  updatePlanItem,
  addPlanItem,
  deletePlanItem,
  setPlanMonthSaved,
  replacePlan,
  applyPlanToBudgets,
  contributeSavingsGoal,
  createDefaultPlan,
} from '../state.js';

import {
  escapeHtml,
  formatTL,
  formatMonthLabel,
  icon,
  openModal,
  showToast,
} from '../ui.js';

import { openTransactionModal } from './transactions.js';

const GROUP_META = {
  need: { label: 'İhtiyaç', color: 'var(--plan-need, var(--accent-primary))' },
  want: { label: 'İstek', color: 'var(--plan-want, var(--accent-warn))' },
  save: { label: 'Birikim', color: 'var(--plan-save, var(--accent-income))' },
};

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/** "9.000", "9000", "9.000,50" ve "9000.5" girişlerini sayıya çevirir. */
export function parseTL(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  let s = String(raw ?? '').replace(/[^\d.,-]/g, '').trim();
  if (!s) return NaN;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const fmtPlain = (n) => new Intl.NumberFormat('tr-TR').format(Math.round(n || 0));
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function sumBy(list, fn) {
  let t = 0;
  for (const x of list) t += fn(x);
  return t;
}

function getWeekRange(today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = (d.getDay() + 6) % 7; // Pazartesi = 0
  const start = new Date(d);
  start.setDate(d.getDate() - dow);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    start: getLocalDateStr(start),
    end: getLocalDateStr(end),
    daysLeft: 7 - dow,
  };
}

/** Plan hesaplamaları (saf fonksiyon; senaryolar için de kullanılır). */
export function computePlan(plan, income = plan.income, { dropOneOff = false } = {}) {
  const items = plan.items.map((it) => ({ ...it, amount: dropOneOff && it.oneOff ? 0 : it.amount }));
  const need = sumBy(items.filter((i) => i.group === 'need'), (i) => i.amount);
  const want = sumBy(items.filter((i) => i.group === 'want'), (i) => i.amount);
  const spend = need + want;
  const save = income - spend;
  return {
    income,
    need,
    want,
    spend,
    save,
    needPct: pct(need, income),
    wantPct: pct(want, income),
    savePct: pct(save, income),
  };
}

function collectActuals(state, ym) {
  const prefix = `${ym}-`;
  const byCat = new Map();
  for (const tx of state.transactions || []) {
    if (!tx || tx.type === 'income' || !String(tx.dateStr).startsWith(prefix)) continue;
    byCat.set(tx.categoryId, (byCat.get(tx.categoryId) || 0) + (Number(tx.amount) || 0));
  }
  if (state.terea?.settings?.includeInFinance) {
    const burned = getTereaMonthStats(ym, state)?.totalBurned || 0;
    if (burned > 0) byCat.set('nikotin', (byCat.get('nikotin') || 0) + burned);
  }
  return byCat;
}

function collectRange(state, startStr, endStr) {
  const byCat = new Map();
  for (const tx of state.transactions || []) {
    if (!tx || tx.type === 'income') continue;
    if (tx.dateStr < startStr || tx.dateStr > endStr) continue;
    byCat.set(tx.categoryId, (byCat.get(tx.categoryId) || 0) + (Number(tx.amount) || 0));
  }
  return byCat;
}

const itemActual = (it, byCat) => sumBy(it.categoryIds, (c) => byCat.get(c) || 0);

function barFill(spent, limit) {
  if (limit <= 0) return spent > 0 ? 'is-danger' : 'is-ok';
  const r = spent / limit;
  if (r > 1) return 'is-danger';
  if (r > 0.8) return 'is-warn';
  return 'is-ok';
}

function stackedBar(parts) {
  const total = sumBy(parts, (p) => Math.max(0, p.value));
  return `
    <div class="plan-stack" role="img" aria-label="${escapeHtml(parts.map((p) => `${p.label} %${p.pct}`).join(', '))}">
      ${parts.map((p) => {
        const w = total > 0 ? (Math.max(0, p.value) / total) * 100 : 0;
        return w > 0 ? `<span style="width:${w}%;background:${p.color};" title="${escapeHtml(p.label)} %${p.pct}"></span>` : '';
      }).join('')}
    </div>`;
}

function estimateBadge(on) {
  return on ? '<span class="badge badge-warn plan-badge" title="Tahmini rakam, netleşince güncelle">tahmini</span>' : '';
}

// ----------------------------------------------------------------------------
// Render
// ----------------------------------------------------------------------------

export function renderPlan(rootEl, ctx = {}) {
  if (!rootEl) return;

  const focusKey = document.activeElement?.dataset?.focusKey || null;

  const state = getState();
  const plan = state.plan;
  const ym = ctx?.ym || getSelectedMonth() || getCurrentMonthStr();
  const currentYm = getCurrentMonthStr();
  const isCurrentMonth = ym === currentYm;
  const calc = computePlan(plan);
  const byCat = collectActuals(state, ym);
  const monthDays = getMonthDays(ym).length;
  const today = new Date();
  const dayOfMonth = isCurrentMonth ? today.getDate() : monthDays;
  const categories = (state.categories || []).filter((c) => c.type === 'expense');
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const hasAmounts = plan.items.some((i) => i.amount > 0);

  const needItems = plan.items.filter((i) => i.group === 'need');
  const wantItems = plan.items.filter((i) => i.group === 'want');
  const plannedCatIds = new Set(plan.items.flatMap((i) => i.categoryIds));

  const actualPlanned = sumBy(plan.items, (i) => itemActual(i, byCat));
  let actualUnplanned = 0;
  for (const [cid, v] of byCat.entries()) if (!plannedCatIds.has(cid)) actualUnplanned += v;
  const actualTotal = actualPlanned + actualUnplanned;
  const expectedByNow = calc.spend * (dayOfMonth / monthDays);

  // Birikim hatırlatması
  const savedThisMonth = plan.savedMonths[currentYm];
  const payday = Number(state.profile?.incomePayday) || 1;
  const goals = state.savingsGoals || [];
  const showSaveBanner = hasAmounts && calc.save > 0 && savedThisMonth === undefined;
  const saveOverdue = today.getDate() >= payday;

  // Geçen ay (baseline) toplamları
  const baselineItems = plan.items.filter((i) => i.baseline !== null);
  const baselineItemsTotal = sumBy(baselineItems, (i) => i.baseline);
  const baselineExtrasTotal = sumBy(plan.baselineExtras, (e) => e.amount);
  const baselineTotal = baselineItemsTotal + baselineExtrasTotal;
  const baselineNeed = sumBy(baselineItems.filter((i) => i.group === 'need'), (i) => i.baseline);
  const baselineWant = baselineTotal - baselineNeed;
  const hasBaseline = baselineTotal > 0;

  // Haftalık takip
  const week = getWeekRange(today);
  const weekByCat = collectRange(state, week.start, week.end);
  const curMonthDays = getMonthDays(currentYm).length;
  const weeklyItems = plan.items.filter((i) => i.weekly);

  // Senaryolar
  const hasOneOff = plan.items.some((i) => i.oneOff && i.amount > 0);
  const scenarioRows = [];
  const incomes = Array.from(new Set([plan.income, ...plan.scenarioIncomes])).sort((a, b) => a - b);
  for (const inc of incomes) {
    scenarioRows.push({ label: `${plan.title}`, income: inc, ...computePlan(plan, inc), isMain: inc === plan.income });
    if (hasOneOff) {
      scenarioRows.push({ label: 'Tek seferlikler hariç (sonraki ay)', income: inc, ...computePlan(plan, inc, { dropOneOff: true }), isMain: false });
    }
  }

  const estimateItems = plan.items.filter((i) => i.estimate || i.note);

  const rowHtml = (it) => {
    const actual = itemActual(it, byCat);
    const remaining = it.amount - actual;
    const share = pct(it.amount, plan.income);
    const catNames = it.categoryIds.map((c) => catMap.get(c)?.name).filter(Boolean).join(', ');
    return `
      <tr>
        <td>
          <div class="plan-item-name">
            <span>${escapeHtml(it.name)}</span>
            ${estimateBadge(it.estimate)}
            ${it.oneOff ? '<span class="badge badge-neutral plan-badge" title="Bu aya özel, sonraki ay plandan çıkar">tek sefer</span>' : ''}
            ${it.weekly ? '<span class="badge badge-primary plan-badge" title="Haftalık limit takibinde">haftalık</span>' : ''}
          </div>
          ${it.note ? `<div class="plan-item-note">${escapeHtml(it.note)}</div>` : ''}
          ${!it.note && catNames ? `<div class="plan-item-note">Kategori: ${escapeHtml(catNames)}</div>` : ''}
        </td>
        <td class="num">
          <input class="input plan-amount-input mono" type="text" inputmode="decimal"
            data-plan-amount="${escapeHtml(it.id)}" data-focus-key="amt-${escapeHtml(it.id)}"
            value="${fmtPlain(it.amount)}" aria-label="${escapeHtml(it.name)} plan tutarı" />
        </td>
        <td class="num mono muted">%${share}</td>
        <td class="num mono">${it.categoryIds.length ? escapeHtml(formatTL(actual)) : '—'}</td>
        <td class="num mono ${remaining < 0 ? 'is-neg' : ''}">${it.categoryIds.length ? escapeHtml(formatTL(remaining)) : '—'}</td>
        <td class="num">
          <button type="button" class="icon-btn plan-row-btn" data-plan-edit="${escapeHtml(it.id)}" aria-label="${escapeHtml(it.name)} düzenle" title="Düzenle">${icon('edit', 15)}</button>
        </td>
      </tr>`;
  };

  const groupHeader = (g, total) => `
    <tr class="plan-group-row">
      <td colspan="6">
        <span class="legend-dot" style="background:${GROUP_META[g].color};"></span>
        <strong>${GROUP_META[g].label}</strong>
        <span class="mono muted">${escapeHtml(formatTL(total))} · %${pct(total, plan.income)}</span>
      </td>
    </tr>`;

  const diffCell = (base, planned) => {
    if (base === null || base === undefined) return '<td class="num muted">?</td><td class="num muted">—</td>';
    const diff = planned - base;
    const cls = diff < 0 ? 'is-pos' : diff > 0 ? 'is-neg' : '';
    const p = base > 0 ? `${diff > 0 ? '+' : diff < 0 ? '−' : ''}%${Math.abs(Math.round((diff / base) * 100))}` : (planned > 0 ? 'yeni' : '—');
    return `<td class="num mono ${cls}">${diff > 0 ? '+' : ''}${escapeHtml(formatTL(diff))}</td><td class="num mono ${cls}">${p}</td>`;
  };

  // Büyük kesintileri kontrol et (tartışma notu)
  const bigCuts = plan.items
    .filter((i) => i.baseline !== null && i.baseline >= 2000 && i.amount < i.baseline * 0.3)
    .sort((a, b) => (b.baseline - b.amount) - (a.baseline - a.amount));
  const bigCutTotal = sumBy(bigCuts, (i) => i.baseline - i.amount);

  rootEl.innerHTML = `
    <div class="stack-lg anim-enter" data-plan-view="1">

      <section class="plan-hero" aria-label="Plan özeti">
        <div class="plan-hero-window">
          <div class="plan-hero-window-bar">${escapeHtml(plan.title)} · Bütçe Planı</div>
          <div class="plan-hero-window-body">${calc.save > 0
            ? `Gelir gelince ilk iş: ${escapeHtml(formatTL(calc.save))} ayır`
            : 'Plan gelire sığmıyor, bir kalemi kıs'}</div>
        </div>
        <h2 class="plan-hero-title">Önce birikim, <em>sonra</em> harcama.</h2>
        <div class="plan-hero-leader"><span>Birikim</span><span class="dots" aria-hidden="true"></span><strong class="mono">${escapeHtml(formatTL(calc.save))} · %${calc.savePct}</strong></div>
        <div class="plan-hero-leader"><span>Harcama</span><span class="dots" aria-hidden="true"></span><strong class="mono">${escapeHtml(formatTL(calc.spend))} / ${escapeHtml(formatTL(plan.income))}</strong></div>
      </section>

      ${!plan.imported && !hasAmounts ? `
        <div class="banner-cta">
          <div>
            <div class="plan-banner-title">Planını yükle veya rakamları gir</div>
            <div class="plan-banner-sub">Kişisel rakamlar herkese açık repoda tutulmuyor. Sana verilen plan dosyasını (.json) içe aktar ya da aşağıdaki tabloya kendin yaz. Veriler sadece bu cihazda saklanır.</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-plan-import>${icon('upload', 15)}<span>Planı içe aktar</span></button>
        </div>` : ''}

      ${showSaveBanner ? `
        <div class="banner-cta plan-save-banner ${saveOverdue ? 'is-due' : ''}">
          <div class="row-gap" style="gap:var(--space-3);">
            <div class="tx-icon" style="color:var(--accent-income);background:var(--accent-income-soft);border-color:var(--accent-income-border);">${icon('wallet', 20)}</div>
            <div>
              <div class="plan-banner-title">${saveOverdue ? 'Önce birikimi ayır' : `Ayın ${payday}'inde birikimi ayır`}: ${escapeHtml(formatTL(calc.save))}</div>
              <div class="plan-banner-sub">Gelir gelince ilk iş bu tutarı ayrı hesaba / vadeliye aktar. Ay sonunda “ne kalırsa” birikim hiç çalışmadı: Eylül ve Ekim'de birikim 0.</div>
            </div>
          </div>
          <div class="row-gap wrap" style="gap:var(--space-2);">
            ${goals.length ? `<button type="button" class="btn btn-success btn-sm" data-plan-saved="goal">${icon('check', 15)}<span>Ayırdım, “${escapeHtml(goals[0].title)}” hedefine ekle</span></button>` : ''}
            <button type="button" class="btn ${goals.length ? 'btn-secondary' : 'btn-success'} btn-sm" data-plan-saved="mark">${icon('check', 15)}<span>Ayırdım</span></button>
          </div>
        </div>` : ''}

      ${savedThisMonth !== undefined ? `
        <div class="plan-saved-note">
          ${icon('check', 15)}
          <span>${escapeHtml(formatMonthLabel(currentYm))} birikimi ayrıldı: <strong class="mono">${escapeHtml(formatTL(savedThisMonth))}</strong></span>
          <button type="button" class="btn btn-ghost btn-sm" data-plan-unsave>Geri al</button>
        </div>` : ''}

      <!-- KPI -->
      <section class="grid-kpi stagger" aria-label="Plan özeti">
        <article class="card kpi-card">
          <div class="kpi-label"><span>Aylık gelir (plan)</span>${icon('trending', 15)}</div>
          <div class="input-group plan-income-group">
            <input id="planIncomeInput" class="input mono" type="text" inputmode="decimal" data-focus-key="income" value="${fmtPlain(plan.income)}" aria-label="Aylık gelir" />
            <span class="input-group-addon">TL</span>
          </div>
          <div class="kpi-meta"><span>Değiştir, tüm tablo yeniden hesaplanır</span></div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>Planlanan harcama</span>${icon('arrowDown', 15)}</div>
          <div class="kpi-value is-expense">${escapeHtml(formatTL(calc.spend))}</div>
          <div class="kpi-meta"><span>İhtiyaç %${calc.needPct}</span><span>İstek %${calc.wantPct}</span></div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>Birikim (ilk gün ayır)</span>${icon('wallet', 15)}</div>
          <div class="kpi-value ${calc.save >= 0 ? 'is-income' : 'is-expense'}">${escapeHtml(formatTL(calc.save))}</div>
          <div class="kpi-meta">
            <span class="badge ${calc.savePct >= plan.targets.save ? 'badge-income' : calc.savePct > 0 ? 'badge-primary' : 'badge-warn'} mono">%${calc.savePct} · hedef %${plan.targets.save}</span>
          </div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>${escapeHtml(formatMonthLabel(ym))} gerçek</span>${icon('chart', 15)}</div>
          <div class="kpi-value ${actualTotal > calc.spend ? 'is-expense' : ''}">${escapeHtml(formatTL(actualTotal))}</div>
          <div class="kpi-meta">
            <span>${isCurrentMonth ? `Bugüne kadar beklenen: <strong class="mono">${escapeHtml(formatTL(expectedByNow))}</strong>` : `Plan: <strong class="mono">${escapeHtml(formatTL(calc.spend))}</strong>`}</span>
            ${actualUnplanned > 0 ? `<span title="Plana bağlı olmayan kategorilerdeki harcama">Plan dışı: <strong class="mono">${escapeHtml(formatTL(actualUnplanned))}</strong></span>` : ''}
          </div>
        </article>
      </section>

      <!-- Dağılım -->
      <section class="card stack-md" aria-labelledby="planMixTitle">
        <div class="row-between wrap">
          <div>
            <h2 class="card-title" id="planMixTitle">İhtiyaç / istek / birikim dağılımı</h2>
            <p class="card-subtitle">Plan, hedef ve ${escapeHtml(plan.baselineLabel)} gerçekleşen</p>
          </div>
          <div class="plan-legend">
            ${['need', 'want', 'save'].map((g) => `<span class="legend-item"><span class="legend-dot" style="background:${GROUP_META[g].color};"></span>${GROUP_META[g].label}</span>`).join('')}
          </div>
        </div>
        <div class="plan-mix-rows">
          <div class="plan-mix-row">
            <span class="plan-mix-label">Plan</span>
            ${stackedBar([
              { label: 'İhtiyaç', value: calc.need, pct: calc.needPct, color: GROUP_META.need.color },
              { label: 'İstek', value: calc.want, pct: calc.wantPct, color: GROUP_META.want.color },
              { label: 'Birikim', value: Math.max(0, calc.save), pct: calc.savePct, color: GROUP_META.save.color },
            ])}
            <span class="plan-mix-pcts mono">%${calc.needPct} / %${calc.wantPct} / %${calc.savePct}</span>
          </div>
          <div class="plan-mix-row">
            <span class="plan-mix-label">Hedef</span>
            ${stackedBar([
              { label: 'İhtiyaç', value: plan.targets.need, pct: plan.targets.need, color: GROUP_META.need.color },
              { label: 'İstek', value: plan.targets.want, pct: plan.targets.want, color: GROUP_META.want.color },
              { label: 'Birikim', value: plan.targets.save, pct: plan.targets.save, color: GROUP_META.save.color },
            ])}
            <span class="plan-mix-pcts mono">
              <input class="plan-target-input mono" data-plan-target="need" data-focus-key="t-need" value="${plan.targets.need}" inputmode="numeric" aria-label="İhtiyaç hedef yüzdesi" />/
              <input class="plan-target-input mono" data-plan-target="want" data-focus-key="t-want" value="${plan.targets.want}" inputmode="numeric" aria-label="İstek hedef yüzdesi" />/
              <input class="plan-target-input mono" data-plan-target="save" data-focus-key="t-save" value="${plan.targets.save}" inputmode="numeric" aria-label="Birikim hedef yüzdesi" />
            </span>
          </div>
          ${hasBaseline ? `
          <div class="plan-mix-row">
            <span class="plan-mix-label">${escapeHtml(plan.baselineLabel)}</span>
            ${stackedBar([
              { label: 'İhtiyaç', value: baselineNeed, pct: pct(baselineNeed, baselineTotal), color: GROUP_META.need.color },
              { label: 'İstek + diğer', value: baselineWant, pct: pct(baselineWant, baselineTotal), color: GROUP_META.want.color },
            ])}
            <span class="plan-mix-pcts mono">%${pct(baselineNeed, baselineTotal)} / %${pct(baselineWant, baselineTotal)} / %0</span>
          </div>` : ''}
        </div>
        ${calc.save < 0 ? `<p class="plan-warn">${icon('alert', 15)} Plan gelirden ${escapeHtml(formatTL(-calc.save))} fazla. Bir kalemi azaltmadan birikim yapılamaz.</p>` : ''}
        ${calc.savePct < plan.targets.save && calc.save >= 0 ? `<p class="plan-hint">Hedef birikim oranı için ayda <strong class="mono">${escapeHtml(formatTL(plan.income * plan.targets.save / 100 - calc.save))}</strong> daha kısman gerekiyor.</p>` : ''}
      </section>

      <!-- Plan tablosu -->
      <section class="card stack-md" aria-labelledby="planTableTitle">
        <div class="row-between wrap">
          <div>
            <h2 class="card-title" id="planTableTitle">${escapeHtml(plan.title)} bütçe tablosu</h2>
            <p class="card-subtitle">Tutara tıklayıp yaz; “${escapeHtml(formatMonthLabel(ym))} gerçek” işlem kayıtlarından${state.terea?.settings?.includeInFinance ? ' ve Terea sayacından' : ''} gelir.</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-plan-add>${icon('plus', 15)}<span>Kalem ekle</span></button>
        </div>
        <div class="plan-table-wrap">
          <table class="plan-table">
            <thead>
              <tr>
                <th>Kalem</th>
                <th class="num">Plan (TL)</th>
                <th class="num">%</th>
                <th class="num">Gerçek</th>
                <th class="num">Kalan</th>
                <th class="num"><span class="sr-only">İşlem</span></th>
              </tr>
            </thead>
            <tbody>
              ${groupHeader('need', calc.need)}
              ${needItems.map(rowHtml).join('')}
              ${groupHeader('want', calc.want)}
              ${wantItems.map(rowHtml).join('')}
              <tr class="plan-group-row plan-save-row">
                <td><span class="legend-dot" style="background:${GROUP_META.save.color};"></span><strong>Birikim</strong> <span class="plan-item-note" style="display:inline;">gelir − harcama, ilk gün ayrılır</span></td>
                <td class="num mono"><strong>${escapeHtml(formatTL(calc.save))}</strong></td>
                <td class="num mono">%${calc.savePct}</td>
                <td class="num mono">${savedThisMonth !== undefined && ym === currentYm ? escapeHtml(formatTL(savedThisMonth)) : (plan.savedMonths[ym] !== undefined ? escapeHtml(formatTL(plan.savedMonths[ym])) : '—')}</td>
                <td></td><td></td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Toplam harcama</td>
                <td class="num mono">${escapeHtml(formatTL(calc.spend))}</td>
                <td class="num mono">%${pct(calc.spend, plan.income)}</td>
                <td class="num mono">${escapeHtml(formatTL(actualPlanned))}</td>
                <td class="num mono ${calc.spend - actualPlanned < 0 ? 'is-neg' : ''}">${escapeHtml(formatTL(calc.spend - actualPlanned))}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section class="grid-2">
        <!-- Haftalık limitler -->
        <article class="card stack-md" aria-labelledby="planWeeklyTitle">
          <div>
            <h2 class="card-title" id="planWeeklyTitle">Bu haftanın limitleri</h2>
            <p class="card-subtitle">${escapeHtml(week.start.slice(8))}.${escapeHtml(week.start.slice(5, 7))} – ${escapeHtml(week.end.slice(8))}.${escapeHtml(week.end.slice(5, 7))} · aylık plan ÷ ${(curMonthDays / 7).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} hafta · ${week.daysLeft} gün kaldı</p>
          </div>
          ${weeklyItems.length === 0 ? '<p class="plan-hint">Bir kalemi düzenleyip “haftalık takip” seçeneğini aç.</p>' : `
          <div class="stack-md">
            ${weeklyItems.map((it) => {
              const limit = it.amount * 7 / curMonthDays;
              const spent = itemActual(it, weekByCat);
              const left = limit - spent;
              const w = limit > 0 ? Math.min(100, (spent / limit) * 100) : (spent > 0 ? 100 : 0);
              return `
                <div class="plan-week-item">
                  <div class="row-between">
                    <span class="plan-week-name">${escapeHtml(it.name)}</span>
                    <span class="mono plan-week-nums"><strong class="${left < 0 ? 'is-neg' : ''}">${escapeHtml(formatTL(spent))}</strong> / ${escapeHtml(formatTL(limit))}</span>
                  </div>
                  <div class="progress-track"><div class="progress-fill ${barFill(spent, limit)}" style="width:${w}%;"></div></div>
                  <div class="row-between plan-week-meta">
                    <span>${limit <= 0 ? (spent > 0 ? 'Bu kalem için plan 0 TL' : 'Plan: 0 TL, bu hafta da sıfır') : left >= 0 ? `Kalan ${escapeHtml(formatTL(left))} · günde ~${escapeHtml(formatTL(left / week.daysLeft))}` : `${escapeHtml(formatTL(-left))} aşıldı`}</span>
                    ${it.categoryIds[0] ? `<button type="button" class="btn btn-ghost btn-sm" data-plan-quickadd="${escapeHtml(it.categoryIds[0])}">${icon('plus', 14)}<span>Harcama</span></button>` : ''}
                  </div>
                </div>`;
            }).join('')}
          </div>`}
        </article>

        <!-- Senaryolar -->
        <article class="card stack-md" aria-labelledby="planScenarioTitle">
          <div>
            <h2 class="card-title" id="planScenarioTitle">Gelir senaryoları</h2>
            <p class="card-subtitle">Harcama planı aynı kalırsa birikim ne olur?</p>
          </div>
          <div class="row-gap wrap plan-scn-inputs" style="gap:var(--space-2);">
            ${plan.scenarioIncomes.map((v, idx) => `
              <div class="input-group plan-scn-input">
                <input class="input mono" type="text" inputmode="decimal" data-plan-scn="${idx}" data-focus-key="scn-${idx}" value="${fmtPlain(v)}" aria-label="Senaryo geliri ${idx + 1}" />
                <span class="input-group-addon">TL</span>
              </div>`).join('')}
            ${plan.scenarioIncomes.length < 4 ? `<button type="button" class="btn btn-ghost btn-sm" data-plan-scn-add>${icon('plus', 14)}<span>Senaryo</span></button>` : ''}
          </div>
          <div class="plan-table-wrap">
            <table class="plan-table plan-table-compact">
              <thead><tr><th>Senaryo</th><th class="num">Gelir</th><th class="num">Harcama</th><th class="num">Birikim</th><th class="num">Oran</th></tr></thead>
              <tbody>
                ${scenarioRows.map((r) => `
                  <tr class="${r.isMain ? 'is-main' : ''}">
                    <td>${escapeHtml(r.label)}</td>
                    <td class="num mono">${escapeHtml(formatTL(r.income))}</td>
                    <td class="num mono">${escapeHtml(formatTL(r.spend))}</td>
                    <td class="num mono ${r.save < 0 ? 'is-neg' : 'is-pos'}"><strong>${escapeHtml(formatTL(r.save))}</strong></td>
                    <td class="num mono">%${r.savePct}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          <p class="plan-hint">Gelir ${escapeHtml(formatTL(plan.income))} varsayılıyor. Fazlası gelirse harcamaya değil doğrudan birikime ekle; senaryo tablosu farkı gösteriyor.</p>
        </article>
      </section>

      <!-- Geçen ay vs plan -->
      <section class="card stack-md" aria-labelledby="planCompareTitle">
        <div class="row-between wrap">
          <div>
            <h2 class="card-title" id="planCompareTitle">${escapeHtml(plan.baselineLabel)} gerçek ile ${escapeHtml(plan.title)} karşılaştırması</h2>
            <p class="card-subtitle">Negatif fark = plana göre tasarruf. “?” = o ay için veri yok.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-plan-baseline-edit>${icon('edit', 15)}<span>Gerçek verileri düzenle</span></button>
        </div>
        ${hasBaseline ? `
        <div class="plan-table-wrap">
          <table class="plan-table plan-table-compact">
            <thead><tr><th>Kalem</th><th class="num">${escapeHtml(plan.baselineLabel)}</th><th class="num">Plan</th><th class="num">Fark</th><th class="num">Değişim</th></tr></thead>
            <tbody>
              ${[...plan.items].sort((a, b) => (b.baseline || 0) - (a.baseline || 0)).map((it) => `
                <tr>
                  <td>${escapeHtml(it.name)}</td>
                  <td class="num mono">${it.baseline === null ? '?' : escapeHtml(formatTL(it.baseline))}</td>
                  <td class="num mono">${escapeHtml(formatTL(it.amount))}</td>
                  ${diffCell(it.baseline, it.amount)}
                </tr>`).join('')}
              ${plan.baselineExtras.map((e) => `
                <tr class="muted-row">
                  <td>${escapeHtml(e.name)} ${e.note ? `<span class="plan-item-note" style="display:inline;">(${escapeHtml(e.note)})</span>` : ''}</td>
                  <td class="num mono">${escapeHtml(formatTL(e.amount))}</td>
                  <td class="num mono">0 TL</td>
                  ${diffCell(e.amount, 0)}
                </tr>`).join('')}
              <tr class="plan-save-row">
                <td><strong>Birikim</strong></td>
                <td class="num mono">0 TL</td>
                <td class="num mono"><strong>${escapeHtml(formatTL(calc.save))}</strong></td>
                <td class="num mono is-pos">+${escapeHtml(formatTL(calc.save))}</td>
                <td class="num mono">—</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Toplam harcama</td>
                <td class="num mono">${escapeHtml(formatTL(baselineTotal))}</td>
                <td class="num mono">${escapeHtml(formatTL(calc.spend))}</td>
                ${diffCell(baselineTotal, calc.spend)}
              </tr>
            </tfoot>
          </table>
        </div>
        ${bigCuts.length ? `
          <div class="plan-callout">
            ${icon('alert', 16)}
            <div>
              <strong>Planın en zayıf noktası:</strong> ${bigCuts.map((i) => escapeHtml(i.name)).join(', ')} kalemlerinde toplam ${escapeHtml(formatTL(bigCutTotal))} kesinti var (%70+ düşüş). Bu kadar sert kesinti genelde ilk iki haftada çöker. Haftalık limitleri takip et; tutmazsa aşmak yerine planı bilinçli olarak güncelle ve farkı birikimden değil başka bir istek kaleminden al.
            </div>
          </div>` : ''}
        ` : '<p class="plan-hint">Henüz karşılaştırma verisi yok. “Gerçek verileri düzenle” ile geçen ayın kategori toplamlarını gir.</p>'}
      </section>

      <!-- Varsayımlar ve sorular -->
      <section class="grid-2">
        <article class="card stack-md" aria-labelledby="planAssumpTitle">
          <div>
            <h2 class="card-title" id="planAssumpTitle">Varsayımlar ve tahminler</h2>
            <p class="card-subtitle">“Tahmini” etiketli rakamları netleşince güncelle.</p>
          </div>
          <ul class="plan-list">
            <li>Gelir her ay <strong class="mono">${escapeHtml(formatTL(plan.income))}</strong> kabul edilir; fazlası birikime.</li>
            <li>Birikim kalan para değil, gelir gelir gelmez ayrılan tutardır.</li>
            ${estimateItems.map((i) => `<li><strong>${escapeHtml(i.name)}</strong>${i.estimate ? ' (tahmini)' : ''}: ${escapeHtml(i.note || 'Tutar tahmini.')}</li>`).join('')}
          </ul>
        </article>
        <article class="card stack-md" aria-labelledby="planQTitle">
          <div class="row-between wrap">
            <div>
              <h2 class="card-title" id="planQTitle">Netleşmesi gerekenler</h2>
              <p class="card-subtitle">Cevapladıkça listeden sil.</p>
            </div>
          </div>
          ${plan.questions.length ? `
          <ul class="plan-list plan-qlist">
            ${plan.questions.map((q, idx) => `
              <li>
                <span>${escapeHtml(q)}</span>
                <button type="button" class="icon-btn plan-row-btn" data-plan-q-del="${idx}" aria-label="Soruyu sil" title="Cevaplandı, sil">${icon('check', 14)}</button>
              </li>`).join('')}
          </ul>` : '<p class="plan-hint">Açık soru yok.</p>'}
          <form class="row-gap" data-plan-q-form style="gap:var(--space-2);">
            <input class="input" type="text" name="q" placeholder="Yeni soru veya not…" data-focus-key="q-new" aria-label="Yeni soru" />
            <button type="submit" class="btn btn-secondary btn-sm">${icon('plus', 14)}</button>
          </form>
        </article>
      </section>

      <!-- Plan işlemleri -->
      <section class="card stack-md" aria-labelledby="planActionsTitle">
        <div>
          <h2 class="card-title" id="planActionsTitle">Plan dosyası ve limitler</h2>
          <p class="card-subtitle">Plan yalnızca bu cihazda saklanır, hiçbir servise gönderilmez. Başka cihaza taşımak için dosya olarak dışa aktar.</p>
        </div>
        <div class="row-gap wrap" style="gap:var(--space-2);">
          <button type="button" class="btn btn-primary btn-sm" data-plan-apply>${icon('target', 15)}<span>Planı kategori limitlerine uygula</span></button>
          <button type="button" class="btn btn-secondary btn-sm" data-plan-import>${icon('upload', 15)}<span>Planı içe aktar</span></button>
          <button type="button" class="btn btn-secondary btn-sm" data-plan-export>${icon('download', 15)}<span>Planı dışa aktar</span></button>
          <button type="button" class="btn btn-ghost btn-sm" data-plan-title-edit>${icon('edit', 15)}<span>Plan adını değiştir</span></button>
          <button type="button" class="btn btn-danger btn-sm" data-plan-reset>${icon('trash', 15)}<span>Planı sıfırla</span></button>
        </div>
        <input type="file" accept="application/json,.json" id="planImportFile" class="hidden" />
      </section>
    </div>
  `;

  bindPlanEvents(rootEl, { plan, calc, currentYm, goals });

  if (focusKey) {
    const el = rootEl.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
    if (el) {
      el.focus();
      if (typeof el.select === 'function') el.select();
    }
  }
}

// ----------------------------------------------------------------------------
// Events
// ----------------------------------------------------------------------------

function bindPlanEvents(root, { plan, calc, currentYm, goals }) {
  root.querySelector('#planIncomeInput')?.addEventListener('change', (e) => {
    const v = parseTL(e.target.value);
    if (Number.isFinite(v) && v >= 0) updatePlan({ income: v });
    else e.target.value = fmtPlain(plan.income);
  });

  root.querySelectorAll('[data-plan-amount]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const v = parseTL(inp.value);
      if (Number.isFinite(v) && v >= 0) updatePlanItem(inp.dataset.planAmount, { amount: v });
      else showToast('Geçerli bir tutar gir (örn. 2.500).', { type: 'warn' });
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') inp.blur();
    });
  });

  root.querySelectorAll('[data-plan-target]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const v = Math.round(parseTL(inp.value));
      if (Number.isFinite(v)) updatePlan({ targets: { ...plan.targets, [inp.dataset.planTarget]: v } });
    });
  });

  root.querySelectorAll('[data-plan-scn]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.planScn);
      const v = parseTL(inp.value);
      const list = [...plan.scenarioIncomes];
      if (Number.isFinite(v) && v > 0) list[idx] = v;
      else list.splice(idx, 1);
      updatePlan({ scenarioIncomes: list });
    });
  });
  root.querySelector('[data-plan-scn-add]')?.addEventListener('click', () => {
    const last = plan.scenarioIncomes[plan.scenarioIncomes.length - 1] || plan.income;
    updatePlan({ scenarioIncomes: [...plan.scenarioIncomes, Math.round(last * 1.2 / 500) * 500] });
  });

  root.querySelectorAll('[data-plan-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openItemModal(btn.dataset.planEdit));
  });
  root.querySelector('[data-plan-add]')?.addEventListener('click', () => {
    addPlanItem({ name: 'Yeni kalem', group: 'want' });
    const items = getState().plan.items;
    openItemModal(items[items.length - 1].id);
  });

  root.querySelectorAll('[data-plan-quickadd]').forEach((btn) => {
    btn.addEventListener('click', () => openTransactionModal({ defaultCategoryId: btn.dataset.planQuickadd, defaultDate: getLocalDateStr() }));
  });

  root.querySelectorAll('[data-plan-saved]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amount = Math.max(0, calc.save);
      if (btn.dataset.planSaved === 'goal' && goals[0]) {
        contributeSavingsGoal(goals[0].id, amount);
      }
      setPlanMonthSaved(currentYm, amount);
      showToast(`${formatTL(amount)} birikim ayrıldı. Bu ayın en önemli işi bitti.`, { type: 'success' });
    });
  });
  root.querySelector('[data-plan-unsave]')?.addEventListener('click', () => {
    setPlanMonthSaved(currentYm, null);
  });

  root.querySelectorAll('[data-plan-q-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.planQDel);
      const questions = plan.questions.filter((_, i) => i !== idx);
      updatePlan({ questions });
    });
  });
  root.querySelector('[data-plan-q-form]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = String(new FormData(e.target).get('q') || '').trim();
    if (q) updatePlan({ questions: [...plan.questions, q] });
  });

  root.querySelector('[data-plan-baseline-edit]')?.addEventListener('click', openBaselineModal);
  root.querySelector('[data-plan-title-edit]')?.addEventListener('click', openTitleModal);

  root.querySelector('[data-plan-apply]')?.addEventListener('click', () => {
    applyPlanToBudgets();
    showToast('Plan tutarları Hedefler sayfasındaki kategori limitlerine ve sabit gelire yazıldı.', { type: 'success', duration: 4200 });
  });

  root.querySelector('[data-plan-export]')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ type: 'butce-plani', version: 1, plan: getState().plan }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `butce-plani-${getLocalDateStr()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 250);
  });

  const fileInput = root.querySelector('#planImportFile');
  root.querySelectorAll('[data-plan-import]').forEach((btn) => btn.addEventListener('click', () => fileInput?.click()));
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const rawPlan = parsed?.plan && typeof parsed.plan === 'object' ? parsed.plan : parsed;
      if (!rawPlan || !Array.isArray(rawPlan.items)) throw new Error('plan.items yok');
      replacePlan({ ...rawPlan, imported: true });
      showToast(`Plan yüklendi: ${getState().plan.title}`, { type: 'success' });
    } catch (err) {
      showToast('Dosya okunamadı. Bütçe planı .json dosyası seçtiğinden emin ol.', { type: 'error', duration: 4500 });
    } finally {
      fileInput.value = '';
    }
  });

  root.querySelector('[data-plan-reset]')?.addEventListener('click', () => {
    const before = getState().plan;
    replacePlan({ ...createDefaultPlan(), savedMonths: {} });
    showToast('Plan şablona döndü.', { type: 'warn', duration: 6000, onUndo: () => replacePlan(before) });
  });
}

function openItemModal(id) {
  const state = getState();
  const it = state.plan.items.find((x) => x.id === id);
  if (!it) return;
  const cats = (state.categories || []).filter((c) => c.type === 'expense');
  const primary = it.categoryIds[0] || '';

  openModal({
    title: 'Plan kalemi',
    width: '540px',
    bodyHtml: `
      <form class="stack-md" id="planItemForm">
        <div class="field">
          <label class="field-label" for="piName">Ad</label>
          <input id="piName" name="name" class="input" type="text" value="${escapeHtml(it.name)}" maxlength="80" required />
        </div>
        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="piAmount">Plan tutarı (TL)</label>
            <input id="piAmount" name="amount" class="input mono" type="text" inputmode="decimal" value="${fmtPlain(it.amount)}" />
          </div>
          <div class="field">
            <label class="field-label" for="piBaseline">Geçen ay gerçek (TL)</label>
            <input id="piBaseline" name="baseline" class="input mono" type="text" inputmode="decimal" value="${it.baseline === null ? '' : fmtPlain(it.baseline)}" placeholder="bilinmiyor" />
          </div>
          <div class="field">
            <label class="field-label" for="piGroup">Grup</label>
            <select id="piGroup" name="group" class="select">
              <option value="need" ${it.group === 'need' ? 'selected' : ''}>İhtiyaç</option>
              <option value="want" ${it.group === 'want' ? 'selected' : ''}>İstek</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="piCat">Gerçek harcamayı bu kategoriden al</label>
            <select id="piCat" name="cat" class="select">
              <option value="">— Bağlama —</option>
              ${cats.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === primary ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="piNote">Not / varsayım</label>
          <textarea id="piNote" name="note" class="textarea" rows="2" maxlength="400">${escapeHtml(it.note)}</textarea>
        </div>
        <div class="stack-sm plan-checks">
          <label><input type="checkbox" name="weekly" ${it.weekly ? 'checked' : ''} /> Haftalık limit takibinde göster</label>
          <label><input type="checkbox" name="estimate" ${it.estimate ? 'checked' : ''} /> Tahmini rakam (netleşmedi)</label>
          <label><input type="checkbox" name="oneOff" ${it.oneOff ? 'checked' : ''} /> Tek seferlik (sonraki ay senaryosunda 0)</label>
        </div>
        <div class="row-between">
          <button type="button" class="btn btn-danger btn-sm" id="piDelete">${icon('trash', 15)}<span>Sil</span></button>
          <div class="row-gap" style="gap:var(--space-2);">
            <button type="button" class="btn btn-ghost btn-sm" id="piCancel">Vazgeç</button>
            <button type="submit" class="btn btn-primary btn-sm">Kaydet</button>
          </div>
        </div>
      </form>`,
    onMount: (body, close) => {
      body.querySelector('#piCancel')?.addEventListener('click', close);
      body.querySelector('#piDelete')?.addEventListener('click', () => {
        const snapshot = getState().plan.items;
        deletePlanItem(id);
        close();
        showToast(`“${it.name}” silindi.`, { type: 'warn', onUndo: () => updatePlan({ items: snapshot }) });
      });
      body.querySelector('#planItemForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const amount = parseTL(fd.get('amount'));
        const baselineRaw = String(fd.get('baseline') || '').trim();
        const baseline = baselineRaw === '' ? null : parseTL(baselineRaw);
        const cat = String(fd.get('cat') || '');
        const rest = it.categoryIds.filter((c) => c !== primary && c !== cat);
        updatePlanItem(id, {
          name: String(fd.get('name') || '').trim() || it.name,
          amount: Number.isFinite(amount) && amount >= 0 ? amount : it.amount,
          baseline: baseline === null || (Number.isFinite(baseline) && baseline >= 0) ? baseline : it.baseline,
          group: fd.get('group') === 'need' ? 'need' : 'want',
          categoryIds: cat ? [cat, ...rest] : rest,
          note: String(fd.get('note') || ''),
          weekly: fd.get('weekly') === 'on',
          estimate: fd.get('estimate') === 'on',
          oneOff: fd.get('oneOff') === 'on',
        });
        close();
      });
    },
  });
}

function openBaselineModal() {
  const plan = getState().plan;
  const row = (e, idx) => `
    <div class="form-grid plan-extra-row" data-idx="${idx}">
      <input class="input" name="name" type="text" value="${escapeHtml(e.name)}" placeholder="Kalem" aria-label="Kalem adı" />
      <input class="input mono" name="amount" type="text" inputmode="decimal" value="${fmtPlain(e.amount)}" aria-label="Tutar" />
    </div>`;
  openModal({
    title: 'Geçen ayın gerçek verileri',
    width: '560px',
    bodyHtml: `
      <form class="stack-md" id="planBaseForm">
        <div class="field">
          <label class="field-label" for="pbLabel">Karşılaştırma ayının adı</label>
          <input id="pbLabel" class="input" type="text" value="${escapeHtml(plan.baselineLabel)}" maxlength="40" />
        </div>
        <p class="plan-hint">Plan kalemlerinin gerçek tutarı her kalemin düzenleme penceresinden girilir. Burada plana girmeyen ek kalemler var (nakit çekim, kişi adına ödemeler vb.). Tutarı 0 veya adı boş bırakılan satır silinir.</p>
        <div class="stack-sm" id="pbRows">
          ${plan.baselineExtras.map(row).join('')}
          ${row({ name: '', amount: 0 }, plan.baselineExtras.length)}
        </div>
        <div class="row-gap" style="gap:var(--space-2);justify-content:flex-end;">
          <button type="button" class="btn btn-ghost btn-sm" id="pbCancel">Vazgeç</button>
          <button type="submit" class="btn btn-primary btn-sm">Kaydet</button>
        </div>
      </form>`,
    onMount: (body, close) => {
      body.querySelector('#pbCancel')?.addEventListener('click', close);
      body.querySelector('#planBaseForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const extras = [];
        body.querySelectorAll('.plan-extra-row').forEach((r) => {
          const name = r.querySelector('[name="name"]').value.trim();
          const amount = parseTL(r.querySelector('[name="amount"]').value);
          const prev = plan.baselineExtras[Number(r.dataset.idx)];
          if (name && Number.isFinite(amount) && amount > 0) extras.push({ name, amount, note: prev?.note || '' });
        });
        updatePlan({ baselineExtras: extras, baselineLabel: body.querySelector('#pbLabel').value.trim() || plan.baselineLabel });
        close();
      });
    },
  });
}

function openTitleModal() {
  const plan = getState().plan;
  openModal({
    title: 'Plan adı',
    width: '420px',
    bodyHtml: `
      <form class="stack-md" id="planTitleForm">
        <div class="field">
          <label class="field-label" for="ptTitle">Ad (örn. Aralık 2026)</label>
          <input id="ptTitle" class="input" type="text" value="${escapeHtml(plan.title)}" maxlength="60" />
        </div>
        <div class="row-gap" style="gap:var(--space-2);justify-content:flex-end;">
          <button type="submit" class="btn btn-primary btn-sm">Kaydet</button>
        </div>
      </form>`,
    onMount: (body, close) => {
      body.querySelector('#planTitleForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        updatePlan({ title: body.querySelector('#ptTitle').value.trim() || plan.title });
        close();
      });
    },
  });
}

