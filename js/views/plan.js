/**
 * js/views/plan.js
 * Bütçe: aylık gelir + harcama kalemleri (ihtiyaç / istek). Gelirden kalan birikimdir.
 * Her kalem bir kategoriye bağlanırsa o ayın gerçek harcaması işlemlerden otomatik gelir.
 * Veriler yalnızca bu cihazdaki tarayıcıda tutulur.
 */

import {
  getState,
  getSelectedMonth,
  getCurrentMonthStr,
  getLocalDateStr,
  getMonthDays,
  getPlanItemActual,
  updateProfile,
  updatePlan,
  updatePlanItem,
  addPlanItem,
  deletePlanItem,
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
const sumBy = (list, fn) => list.reduce((t, x) => t + fn(x), 0);

function spentByCategory(state, startStr, endStr) {
  const byCat = new Map();
  for (const tx of state.transactions || []) {
    if (!tx || tx.type === 'income' || tx.dateStr < startStr || tx.dateStr > endStr) continue;
    byCat.set(tx.categoryId, (byCat.get(tx.categoryId) || 0) + (Number(tx.amount) || 0));
  }
  return byCat;
}

function getWeekRange(today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = (d.getDay() + 6) % 7; // Pazartesi = 0
  const start = new Date(d);
  start.setDate(d.getDate() - dow);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: getLocalDateStr(start), end: getLocalDateStr(end), daysLeft: 7 - dow };
}

function barFill(spent, limit) {
  if (limit <= 0) return spent > 0 ? 'is-danger' : 'is-ok';
  const r = spent / limit;
  return r > 1 ? 'is-danger' : r > 0.8 ? 'is-warn' : 'is-ok';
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

export function renderPlan(rootEl, ctx = {}) {
  if (!rootEl) return;
  const focusKey = document.activeElement?.dataset?.focusKey || null;

  const state = getState();
  const items = state.plan.items;
  const income = Number(state.profile?.monthlyFixedIncome) || 0;
  const ym = ctx?.ym || getSelectedMonth() || getCurrentMonthStr();
  const days = getMonthDays(ym);
  const byCat = spentByCategory(state, days[0], days[days.length - 1]);
  const catMap = new Map((state.categories || []).map((c) => [c.id, c]));

  const need = sumBy(items.filter((i) => i.group === 'need'), (i) => i.amount);
  const want = sumBy(items.filter((i) => i.group === 'want'), (i) => i.amount);
  const spend = need + want;
  const save = income - spend;

  const plannedCatIds = new Set(items.flatMap((i) => i.categoryIds));
  const actualPlanned = sumBy(items, (i) => getPlanItemActual(i, byCat));
  let actualUnplanned = 0;
  for (const [cid, v] of byCat.entries()) if (!plannedCatIds.has(cid)) actualUnplanned += v;

  // Haftalık takip her zaman bugünün haftasını gösterir (seçili aydan bağımsız)
  const week = getWeekRange();
  const weekByCat = spentByCategory(state, week.start, week.end);
  const curMonthDays = getMonthDays(getCurrentMonthStr()).length;
  const weeklyItems = items.filter((i) => i.weekly);

  const rowHtml = (it) => {
    const linked = it.categoryIds.length > 0;
    const actual = getPlanItemActual(it, byCat);
    const remaining = it.amount - actual;
    const catNames = it.categoryIds.map((c) => catMap.get(c)?.name).filter(Boolean).join(', ');
    return `
      <tr>
        <td>
          <div class="plan-item-name">
            <span>${escapeHtml(it.name)}</span>
            ${it.weekly ? '<span class="badge badge-primary plan-badge" title="Haftalık limit takibinde">haftalık</span>' : ''}
          </div>
          <div class="plan-item-note">${catNames ? escapeHtml(catNames) : 'Kategoriye bağlı değil'}</div>
        </td>
        <td class="num">
          <input class="input plan-amount-input mono" type="text" inputmode="decimal"
            data-plan-amount="${escapeHtml(it.id)}" data-focus-key="amt-${escapeHtml(it.id)}"
            value="${fmtPlain(it.amount)}" aria-label="${escapeHtml(it.name)} plan tutarı" />
        </td>
        <td class="num mono">${linked ? escapeHtml(formatTL(actual)) : '—'}</td>
        <td class="num mono ${remaining < 0 ? 'is-neg' : ''}">${linked ? escapeHtml(formatTL(remaining)) : '—'}</td>
        <td class="num">
          <button type="button" class="icon-btn plan-row-btn" data-plan-edit="${escapeHtml(it.id)}" aria-label="${escapeHtml(it.name)} düzenle" title="Düzenle">${icon('edit', 15)}</button>
        </td>
      </tr>`;
  };

  const groupRows = (g, total) => {
    const list = items.filter((i) => i.group === g);
    if (!list.length) return '';
    return `
      <tr class="plan-group-row">
        <td colspan="5">
          <span class="legend-dot" style="background:${GROUP_META[g].color};"></span>
          <strong>${GROUP_META[g].label}</strong>
          <span class="mono muted">${escapeHtml(formatTL(total))}${income > 0 ? ` · %${pct(total, income)}` : ''}</span>
        </td>
      </tr>
      ${list.map(rowHtml).join('')}`;
  };

  rootEl.innerHTML = `
    <div class="stack-lg anim-enter" data-plan-view="1">

      <section class="plan-hero" aria-label="Plan özeti">
        <div class="plan-hero-window">
          <div class="plan-hero-window-bar">Bütçe</div>
          <div class="plan-hero-window-body">${income <= 0
            ? 'Önce aylık gelirini gir'
            : save >= 0 ? `Gelir gelince ilk iş: ${escapeHtml(formatTL(save))} ayır` : 'Plan gelire sığmıyor, bir kalemi kıs'}</div>
        </div>
        <h2 class="plan-hero-title">Önce birikim, <em>sonra</em> harcama.</h2>
      </section>

      <section class="grid-kpi stagger" aria-label="Bütçe özeti">
        <article class="card kpi-card">
          <div class="kpi-label"><span>Aylık gelir</span>${icon('trending', 15)}</div>
          <div class="input-group plan-income-group">
            <input id="planIncomeInput" class="input mono" type="text" inputmode="decimal" data-focus-key="income" value="${income > 0 ? fmtPlain(income) : ''}" placeholder="0" aria-label="Aylık gelir" />
            <span class="input-group-addon">TL</span>
          </div>
          <div class="kpi-meta"><span>Maaş vb. düzenli gelir. Ek gelirleri işlem olarak ekle.</span></div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>Planlanan harcama</span>${icon('arrowDown', 15)}</div>
          <div class="kpi-value is-expense">${escapeHtml(formatTL(spend))}</div>
          <div class="kpi-meta"><span>İhtiyaç ${escapeHtml(formatTL(need))}</span><span>İstek ${escapeHtml(formatTL(want))}</span></div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>Birikim</span>${icon('wallet', 15)}</div>
          <div class="kpi-value ${save >= 0 ? 'is-income' : 'is-expense'}">${escapeHtml(formatTL(save))}</div>
          <div class="kpi-meta"><span>Gelir − planlanan harcama${income > 0 ? ` · %${pct(save, income)}` : ''}</span></div>
        </article>
        <article class="card kpi-card">
          <div class="kpi-label"><span>${escapeHtml(formatMonthLabel(ym))} harcanan</span>${icon('chart', 15)}</div>
          <div class="kpi-value ${actualPlanned + actualUnplanned > spend && spend > 0 ? 'is-expense' : ''}">${escapeHtml(formatTL(actualPlanned + actualUnplanned))}</div>
          <div class="kpi-meta">
            <span>Plan: <strong class="mono">${escapeHtml(formatTL(spend))}</strong></span>
            ${actualUnplanned > 0 ? `<span title="Hiçbir plan kalemine bağlı olmayan kategorilerdeki harcama">Plan dışı: <strong class="mono">${escapeHtml(formatTL(actualUnplanned))}</strong></span>` : ''}
          </div>
        </article>
      </section>

      ${income > 0 && spend > 0 ? `
      <section class="card stack-md" aria-labelledby="planMixTitle">
        <div class="row-between wrap">
          <h2 class="card-title" id="planMixTitle">Gelirin nereye gidiyor</h2>
          <div class="plan-legend">
            ${['need', 'want', 'save'].map((g) => `<span class="legend-item"><span class="legend-dot" style="background:${GROUP_META[g].color};"></span>${GROUP_META[g].label}</span>`).join('')}
          </div>
        </div>
        <div class="plan-mix-rows">
          <div class="plan-mix-row">
            ${stackedBar([
              { label: 'İhtiyaç', value: need, pct: pct(need, income), color: GROUP_META.need.color },
              { label: 'İstek', value: want, pct: pct(want, income), color: GROUP_META.want.color },
              { label: 'Birikim', value: Math.max(0, save), pct: pct(save, income), color: GROUP_META.save.color },
            ])}
            <span class="plan-mix-pcts mono">%${pct(need, income)} / %${pct(want, income)} / %${pct(save, income)}</span>
          </div>
        </div>
        ${save < 0 ? `<p class="plan-warn">${icon('alert', 15)} Plan gelirden ${escapeHtml(formatTL(-save))} fazla. Bir kalemi azalt.</p>` : ''}
      </section>` : ''}

      <section class="card stack-md" aria-labelledby="planTableTitle">
        <div class="row-between wrap">
          <div>
            <h2 class="card-title" id="planTableTitle">Harcama kalemleri</h2>
            <p class="card-subtitle">Tutarı tıklayıp yaz. “Harcanan” ${escapeHtml(formatMonthLabel(ym))} işlemlerinden gelir.</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-plan-add>${icon('plus', 15)}<span>Kalem ekle</span></button>
        </div>
        ${items.length === 0 ? `
          <p class="plan-hint">Henüz kalem yok. Market, faturalar, kafe gibi aylık harcamalarını ekle ve her birini bir kategoriye bağla.</p>
        ` : `
        <div class="plan-table-wrap">
          <table class="plan-table">
            <thead>
              <tr>
                <th>Kalem</th>
                <th class="num">Plan (TL)</th>
                <th class="num">Harcanan</th>
                <th class="num">Kalan</th>
                <th class="num"><span class="sr-only">Düzenle</span></th>
              </tr>
            </thead>
            <tbody>
              ${groupRows('need', need)}
              ${groupRows('want', want)}
            </tbody>
            <tfoot>
              <tr>
                <td>Toplam</td>
                <td class="num mono">${escapeHtml(formatTL(spend))}</td>
                <td class="num mono">${escapeHtml(formatTL(actualPlanned))}</td>
                <td class="num mono ${spend - actualPlanned < 0 ? 'is-neg' : ''}">${escapeHtml(formatTL(spend - actualPlanned))}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>`}
      </section>

      ${weeklyItems.length ? `
      <section class="card stack-md" aria-labelledby="planWeeklyTitle">
        <div>
          <h2 class="card-title" id="planWeeklyTitle">Bu haftanın limitleri</h2>
          <p class="card-subtitle">${escapeHtml(week.start.slice(8))}.${escapeHtml(week.start.slice(5, 7))} – ${escapeHtml(week.end.slice(8))}.${escapeHtml(week.end.slice(5, 7))} · ${week.daysLeft} gün kaldı</p>
        </div>
        <div class="grid-2">
          ${weeklyItems.map((it) => {
            const limit = it.amount * 7 / curMonthDays;
            const spent = getPlanItemActual(it, weekByCat);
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
                  <span>${left >= 0 ? `Kalan ${escapeHtml(formatTL(left))} · günde ~${escapeHtml(formatTL(left / week.daysLeft))}` : `${escapeHtml(formatTL(-left))} aşıldı`}</span>
                  ${it.categoryIds[0] ? `<button type="button" class="btn btn-ghost btn-sm" data-plan-quickadd="${escapeHtml(it.categoryIds[0])}">${icon('plus', 14)}<span>Harcama</span></button>` : ''}
                </div>
              </div>`;
          }).join('')}
        </div>
      </section>` : ''}
    </div>
  `;

  bindPlanEvents(rootEl, income);

  if (focusKey) {
    const el = rootEl.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
    if (el) {
      el.focus();
      if (typeof el.select === 'function') el.select();
    }
  }
}

function bindPlanEvents(root, income) {
  const incomeInput = root.querySelector('#planIncomeInput');
  incomeInput?.addEventListener('change', () => {
    const v = incomeInput.value.trim() === '' ? 0 : parseTL(incomeInput.value);
    if (Number.isFinite(v) && v >= 0) updateProfile({ monthlyFixedIncome: v });
    else incomeInput.value = income > 0 ? fmtPlain(income) : '';
  });
  incomeInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') incomeInput.blur(); });

  root.querySelectorAll('[data-plan-amount]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const v = parseTL(inp.value);
      if (Number.isFinite(v) && v >= 0) updatePlanItem(inp.dataset.planAmount, { amount: v });
      else showToast('Geçerli bir tutar gir (örn. 2.500).', { type: 'warn' });
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  root.querySelectorAll('[data-plan-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openItemModal(btn.dataset.planEdit));
  });
  root.querySelector('[data-plan-add]')?.addEventListener('click', () => openItemModal(null));

  root.querySelectorAll('[data-plan-quickadd]').forEach((btn) => {
    btn.addEventListener('click', () => openTransactionModal({ defaultCategoryId: btn.dataset.planQuickadd, defaultDate: getLocalDateStr() }));
  });
}

/** id null ise yeni kalem; kalem ancak Kaydet'e basılınca oluşur. */
function openItemModal(id) {
  const state = getState();
  const it = id ? state.plan.items.find((x) => x.id === id) : null;
  if (id && !it) return;
  const draft = it || { name: '', group: 'want', amount: 0, categoryIds: [], weekly: false };
  const cats = (state.categories || []).filter((c) => c.type === 'expense');
  const primary = draft.categoryIds[0] || '';

  openModal({
    title: it ? 'Kalemi düzenle' : 'Yeni kalem',
    width: '480px',
    bodyHtml: `
      <form class="stack-md" id="planItemForm">
        <div class="field">
          <label class="field-label" for="piName">Ad</label>
          <input id="piName" name="name" class="input" type="text" value="${escapeHtml(draft.name)}" maxlength="80" placeholder="Örn. Market" required />
        </div>
        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="piAmount">Aylık tutar (TL)</label>
            <input id="piAmount" name="amount" class="input mono" type="text" inputmode="decimal" value="${draft.amount ? fmtPlain(draft.amount) : ''}" placeholder="0" />
          </div>
          <div class="field">
            <label class="field-label" for="piGroup">Tür</label>
            <select id="piGroup" name="group" class="select">
              <option value="need" ${draft.group === 'need' ? 'selected' : ''}>İhtiyaç</option>
              <option value="want" ${draft.group === 'want' ? 'selected' : ''}>İstek</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="piCat">Harcanan tutarı bu kategoriden al</label>
          <select id="piCat" name="cat" class="select">
            <option value="">— Bağlama —</option>
            ${cats.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === primary ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <label class="plan-checks"><input type="checkbox" name="weekly" ${draft.weekly ? 'checked' : ''} /> Haftalık limit olarak da takip et</label>
        <div class="row-between">
          ${it ? `<button type="button" class="btn btn-danger btn-sm" id="piDelete">${icon('trash', 15)}<span>Sil</span></button>` : '<span></span>'}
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
        const name = String(fd.get('name') || '').trim();
        if (!name) return;
        const amount = parseTL(fd.get('amount') || '0');
        const cat = String(fd.get('cat') || '');
        const rest = draft.categoryIds.filter((c) => c !== primary && c !== cat);
        const values = {
          name,
          amount: Number.isFinite(amount) && amount >= 0 ? amount : draft.amount,
          group: fd.get('group') === 'need' ? 'need' : 'want',
          categoryIds: cat ? [cat, ...rest] : rest,
          weekly: fd.get('weekly') === 'on',
        };
        if (it) updatePlanItem(id, values);
        else addPlanItem(values);
        close();
      });
      requestAnimationFrame(() => body.querySelector('#piName')?.focus());
    },
  });
}
