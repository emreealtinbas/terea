/**
 * js/views/overview.js
 * Aylık özet: 4 gösterge, günlük harcama / gelir-gider grafiği,
 * kategori dağılımı, öngörüler ve son işlemler.
 */

import {
  getState,
  getSelectedMonth,
  getCurrentMonthStr,
  getMonthFinanceSummary,
} from '../state.js';

import {
  escapeHtml,
  formatTL,
  formatMonthLabel,
  formatDateTR,
  getPaymentMethodLabel,
  icon,
  animateValue,
  renderEmptyState,
} from '../ui.js';

import {
  renderMonthlyDailyChart,
  renderIncomeVsExpenseChart,
  renderCategoryDonutChart,
} from '../charts.js';

import { openTransactionModal } from './transactions.js';

let analyticsSubTab = 'daily'; // 'daily' | 'cashflow'

function safeColor(color, fallback = '#64748B') {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function hexToRgba(hex, alpha = 0.14) {
  const safe = safeColor(hex, '#64748B').slice(1);
  let r = 100;
  let g = 116;
  let b = 139;
  if (safe.length === 3) {
    r = parseInt(safe[0] + safe[0], 16);
    g = parseInt(safe[1] + safe[1], 16);
    b = parseInt(safe[2] + safe[2], 16);
  } else if (safe.length >= 6) {
    r = parseInt(safe.slice(0, 2), 16);
    g = parseInt(safe.slice(2, 4), 16);
    b = parseInt(safe.slice(4, 6), 16);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function renderOverview(rootEl, ctx = {}) {
  if (!rootEl) return;

  const state = getState();
  const ym = ctx?.ym || getSelectedMonth() || getCurrentMonthStr();
  const navigate = typeof ctx?.navigate === 'function' ? ctx.navigate : () => {};
  const openQuickAdd = typeof ctx?.openQuickAdd === 'function'
    ? ctx.openQuickAdd
    : (opts) => openTransactionModal(opts);

  const summary = getMonthFinanceSummary(ym, state);
  const hasPlan = summary.planTotal > 0;

  // 4. gösterge: bu ay için günlük harcama hakkı, geçmiş/gelecek ay için bütçe durumu
  const planLeft = summary.planTotal - summary.totalExpense;
  let fourthKpi;
  if (summary.isCurrentMonth) {
    fourthKpi = {
      title: 'Günlük harcama hakkı',
      value: summary.dailySafeSpend,
      cls: 'is-primary',
      meta: `<span>Kalan ${summary.remainingDays} gün</span><span>${hasPlan ? `Planda ${escapeHtml(formatTL(Math.max(0, planLeft)))} kaldı` : 'Gelirden kalan bazlı'}</span>`,
    };
  } else {
    fourthKpi = {
      title: hasPlan ? 'Plana göre kalan' : 'Plan yok',
      value: hasPlan ? planLeft : 0,
      cls: hasPlan && planLeft < 0 ? 'is-expense' : 'is-primary',
      meta: hasPlan
        ? `<span>Plan: <strong class="mono">${escapeHtml(formatTL(summary.planTotal))}</strong> (%${summary.planPct})</span>`
        : '<span>Bütçe sayfasında kalem ekle</span>',
    };
  }

  // MoM trend badge for Toplam Harcama
  let momTrendHtml = '<span class="kpi-trend is-neutral">Önceki ay yok</span>';
  if (summary.momChangePct !== null) {
    if (summary.momChangePct > 0) {
      momTrendHtml = `<span class="kpi-trend is-down">+%${summary.momChangePct} geçen aya göre</span>`;
    } else if (summary.momChangePct < 0) {
      momTrendHtml = `<span class="kpi-trend is-up">-%${Math.abs(summary.momChangePct)} geçen aya göre</span>`;
    } else {
      momTrendHtml = '<span class="kpi-trend is-neutral">%0 değişim</span>';
    }
  }

  // Recent 6 transactions for selected month
  const categories = Array.isArray(state.categories) ? state.categories : [];
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const monthPrefix = `${ym}-`;
  const monthTransactions = (Array.isArray(state.transactions) ? state.transactions : [])
    .filter((tx) => tx && typeof tx.dateStr === 'string' && tx.dateStr.startsWith(monthPrefix))
    .sort((a, b) => {
      const dCmp = String(b.dateStr).localeCompare(String(a.dateStr));
      if (dCmp !== 0) return dCmp;
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
  const recentTxs = monthTransactions.slice(0, 6);

  const renderRecentTxHtml = () => {
    if (recentTxs.length === 0) {
      return renderEmptyState({
        iconName: 'wallet',
        title: `${formatMonthLabel(ym)} için işlem yok`,
        description: 'İlk gelir veya giderini ekleyerek nakit akışını canlı takip et.',
        actionHtml: '<button type="button" id="ovEmptyAddTxBtn" class="btn btn-primary btn-sm">+ İşlem Ekle</button>',
      });
    }

    return `
      <div class="tx-list">
        ${recentTxs.map((tx) => {
          const cat = categoryMap.get(tx.categoryId) || {
            name: tx.type === 'income' ? 'Diğer Gelir' : 'Diğer Gider',
            icon: 'tag',
            color: '#64748B',
          };
          const col = safeColor(cat.color);
          const isIncome = tx.type === 'income';
          const amountText = isIncome
            ? formatTL(tx.amount, { showSign: true })
            : formatTL(-Math.abs(tx.amount));
          return `
            <button
              type="button"
              class="tx-row"
              data-ov-edit-tx="${escapeHtml(tx.id)}"
              style="width:100%;text-align:left;"
            >
              <div
                class="tx-icon"
                style="color:${col};background-color:${hexToRgba(col, 0.14)};border-color:${hexToRgba(col, 0.28)};"
              >
                ${icon(cat.icon, 17)}
              </div>
              <div class="tx-info">
                <div class="tx-title">${escapeHtml(tx.note || cat.name)}</div>
                <div class="tx-meta">
                  <span>${escapeHtml(cat.name)}</span>
                  <span>•</span>
                  <span>${escapeHtml(formatDateTR(tx.dateStr, { relative: true }))}</span>
                  <span>•</span>
                  <span>${escapeHtml(getPaymentMethodLabel(tx.paymentMethod))}</span>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount ${isIncome ? 'is-income' : 'is-expense'}">${escapeHtml(amountText)}</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;
  };

  const insightsHtml = summary.insights.length > 0
    ? `
      <ul class="insight-list">
        ${summary.insights.map((ins) => {
          const tone = ['good', 'warn', 'danger', 'info'].includes(ins.tone) ? ins.tone : 'info';
          return `
            <li class="insight-item">
              <span class="insight-dot is-${tone}" aria-hidden="true"></span>
              <div>
                <div style="font-weight:700;color:var(--text-primary);margin-bottom:2px;">${escapeHtml(ins.title)}</div>
                <div style="font-size:var(--text-xs);color:var(--text-secondary);">${escapeHtml(ins.detail)}</div>
              </div>
            </li>
          `;
        }).join('')}
      </ul>
    `
    : renderEmptyState({
        iconName: 'sparkles',
        title: 'Öngörü hazırlanıyor',
        description: 'Harcama ve gelir verilerin biriktikçe kişisel öneriler burada görünür.',
      });

  const needsIncomeBanner = summary.fixedIncome <= 0 && !hasPlan;

  rootEl.innerHTML = `
    <div class="stack-lg anim-enter" data-overview-view="1">
      ${needsIncomeBanner ? `
        <div class="banner-cta">
          <div class="row-gap" style="gap:var(--space-3);">
            <div class="tx-icon" style="color:var(--accent-income);background:var(--accent-income-soft);border-color:var(--accent-income-border);">
              ${icon('wallet', 20)}
            </div>
            <div>
              <div style="font-size:var(--text-md);font-weight:700;color:var(--text-primary);">Bütçeni kur</div>
              <div style="font-size:var(--text-xs);color:var(--text-secondary);">
                Aylık gelirini ve harcama kalemlerini gir; günlük harcama hakkın ve limit uyarıların buradan takip edilir.
              </div>
            </div>
          </div>
          <button type="button" id="ovGoPlanBtn" class="btn btn-primary btn-sm">
            ${icon('chevronRight', 15)}
            <span>Bütçe'ye git</span>
          </button>
        </div>
      ` : ''}

      <!-- 4 KPI Cards -->
      <section class="grid-kpi stagger" aria-label="Aylık temel finans göstergeleri">
        <article class="card card-interactive kpi-card">
          <div class="kpi-label">
            <span>Toplam Gelir</span>
            <span style="color:var(--accent-income);display:inline-flex;">${icon('trending', 15)}</span>
          </div>
          <div id="kpiTotalIncome" class="kpi-value is-income">${escapeHtml(formatTL(summary.totalIncome))}</div>
          <div class="kpi-meta">
            <span>Sabit: <strong class="mono">${escapeHtml(formatTL(summary.fixedIncome))}</strong></span>
            <span>Ek: <strong class="mono">${escapeHtml(formatTL(summary.extraIncome))}</strong></span>
          </div>
        </article>

        <article class="card card-interactive kpi-card">
          <div class="kpi-label">
            <span>Toplam Harcama</span>
            <span style="color:var(--accent-expense);display:inline-flex;">${icon('arrowDown', 15)}</span>
          </div>
          <div id="kpiTotalExpense" class="kpi-value is-expense">${escapeHtml(formatTL(summary.totalExpense))}</div>
          <div class="kpi-meta">
            ${momTrendHtml}
            <span>${monthTransactions.filter((t) => t.type !== 'income').length} gider işlemi</span>
          </div>
        </article>

        <article class="card card-interactive kpi-card">
          <div class="kpi-label">
            <span>Net (gelir − gider)</span>
            <span style="color:${summary.netBalance >= 0 ? 'var(--accent-income)' : 'var(--accent-expense)'};display:inline-flex;">
              ${icon('wallet', 15)}
            </span>
          </div>
          <div id="kpiNetBalance" class="kpi-value ${summary.netBalance >= 0 ? 'is-income' : 'is-expense'}">
            ${escapeHtml(formatTL(summary.netBalance, { showSign: summary.netBalance > 0 }))}
          </div>
          <div class="kpi-meta">
            <span class="badge ${summary.savingsRate >= 20 ? 'badge-income' : summary.savingsRate > 0 ? 'badge-primary' : 'badge-warn'} mono">
              Gelirin %${summary.savingsRate}'i kaldı
            </span>
          </div>
        </article>

        <article class="card card-interactive kpi-card">
          <div class="kpi-label">
            <span>${escapeHtml(fourthKpi.title)}</span>
            <span style="color:var(--accent-primary);display:inline-flex;">${icon('target', 15)}</span>
          </div>
          <div id="kpiDailySafe" class="kpi-value ${fourthKpi.cls}">
            ${escapeHtml(formatTL(fourthKpi.value))}
          </div>
          <div class="kpi-meta">
            ${fourthKpi.meta}
          </div>
        </article>
      </section>

      <!-- Visual Analytics Row -->
      <section class="grid-asymmetric">
        <article class="card stack-md">
          <div class="row-between wrap">
            <div>
              <h2 class="card-title" id="ovAnalyticsTitle">
                ${analyticsSubTab === 'daily' ? 'Günlük Harcama Akışı' : 'Gelir / Gider Dengesi'}
              </h2>
              <p class="card-subtitle" id="ovAnalyticsSub">
                ${analyticsSubTab === 'daily'
                  ? `${escapeHtml(formatMonthLabel(ym))} günlük harcama sütunları`
                  : `${escapeHtml(formatMonthLabel(ym))} sabit/ek gelir ve gider`
                }
              </p>
            </div>
            <div class="segmented" role="tablist" aria-label="Analiz grafiği seçimi">
              <button
                type="button"
                class="segmented-btn ${analyticsSubTab === 'daily' ? 'is-active' : ''}"
                data-ov-chart-tab="daily"
                role="tab"
                aria-selected="${analyticsSubTab === 'daily' ? 'true' : 'false'}"
              >Günlük Akış</button>
              <button
                type="button"
                class="segmented-btn ${analyticsSubTab === 'cashflow' ? 'is-active' : ''}"
                data-ov-chart-tab="cashflow"
                role="tab"
                aria-selected="${analyticsSubTab === 'cashflow' ? 'true' : 'false'}"
              >Gelir / Gider</button>
            </div>
          </div>

          <div id="ovMainChartContainer"></div>
        </article>

        <article class="card stack-md">
          <div class="card-header" style="margin-bottom:0;">
            <div>
              <h2 class="card-title">Kategori Dağılımı</h2>
              <p class="card-subtitle">Detayları görmek için bir kategoriye tıkla</p>
            </div>
            <button type="button" id="ovGoPlanLimitsBtn" class="btn btn-ghost btn-sm">
              <span>Bütçe</span>
              ${icon('chevronRight', 14)}
            </button>
          </div>
          <div id="ovDonutContainer"></div>
        </article>
      </section>

      <!-- Secondary Row: Insights + Recent Transactions -->
      <section class="grid-2">
        <article class="card stack-md">
          <div class="card-header" style="margin-bottom:0;">
            <div>
              <h2 class="card-title">Durum</h2>
              <p class="card-subtitle">${escapeHtml(formatMonthLabel(ym))} için öne çıkanlar</p>
            </div>
          </div>

          ${insightsHtml}

        </article>

        <article class="card stack-md">
          <div class="row-between wrap">
            <div>
              <h2 class="card-title">Son İşlemler</h2>
              <p class="card-subtitle">${escapeHtml(formatMonthLabel(ym))} dönemindeki en son kayıtlar</p>
            </div>
            <div class="row-gap" style="gap:var(--space-2);">
              <button type="button" id="ovAddTxBtn" class="btn btn-primary btn-sm">
                ${icon('plus', 14)}
                <span>Yeni İşlem</span>
              </button>
              <button type="button" id="ovViewAllTxBtn" class="btn btn-ghost btn-sm">
                <span>Tümünü Gör</span>
                ${icon('chevronRight', 14)}
              </button>
            </div>
          </div>

          ${renderRecentTxHtml()}
        </article>
      </section>

    </div>
  `;

  // Animate KPI values smoothly
  animateValue(rootEl.querySelector('#kpiTotalIncome'), summary.totalIncome, {
    formatter: (v) => formatTL(v),
  });
  animateValue(rootEl.querySelector('#kpiTotalExpense'), summary.totalExpense, {
    formatter: (v) => formatTL(v),
  });
  animateValue(rootEl.querySelector('#kpiNetBalance'), summary.netBalance, {
    formatter: (v) => formatTL(v, { showSign: v > 0 }),
  });
  animateValue(rootEl.querySelector('#kpiDailySafe'), fourthKpi.value, {
    formatter: (v) => formatTL(v),
  });

  // Render Analytics Left Chart (Günlük Akış / Gelir-Gider)
  const mainChartEl = rootEl.querySelector('#ovMainChartContainer');
  const chartTitleEl = rootEl.querySelector('#ovAnalyticsTitle');
  const chartSubEl = rootEl.querySelector('#ovAnalyticsSub');

  const drawLeftAnalyticsChart = () => {
    if (!mainChartEl) return;
    if (analyticsSubTab === 'cashflow') {
      if (chartTitleEl) chartTitleEl.textContent = 'Gelir / Gider Dengesi';
      if (chartSubEl) {
        chartSubEl.textContent = `${formatMonthLabel(ym)} sabit/ek gelir ve gider`;
      }
      renderIncomeVsExpenseChart(mainChartEl, {
        fixedIncome: summary.fixedIncome,
        extraIncome: summary.extraIncome,
        regularExpense: summary.totalExpense,
      });
    } else {
      if (chartTitleEl) chartTitleEl.textContent = 'Günlük Harcama Akışı';
      if (chartSubEl) {
        chartSubEl.textContent = `${formatMonthLabel(ym)} günlük harcama sütunları`;
      }
      renderMonthlyDailyChart(mainChartEl, summary.dailyExpenses, {
        dailyBudgetLine: summary.dailySafeSpend > 0 ? Math.round(summary.dailySafeSpend) : 0,
      });
    }
  };

  drawLeftAnalyticsChart();

  rootEl.querySelectorAll('[data-ov-chart-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTab = btn.dataset.ovChartTab === 'cashflow' ? 'cashflow' : 'daily';
      if (nextTab === analyticsSubTab) return;
      analyticsSubTab = nextTab;
      rootEl.querySelectorAll('[data-ov-chart-tab]').forEach((b) => {
        const active = b.dataset.ovChartTab === analyticsSubTab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      drawLeftAnalyticsChart();
    });
  });

  // Render Category Donut Chart with drill-down navigation
  const donutEl = rootEl.querySelector('#ovDonutContainer');
  renderCategoryDonutChart(donutEl, summary.categoryBreakdown, {
    totalExpense: summary.totalExpense,
    onSelectCategory: (categoryId) => {
      navigate('transactions', { categoryId });
    },
  });

  rootEl.querySelector('#ovGoPlanBtn')?.addEventListener('click', () => navigate('plan'));
  rootEl.querySelector('#ovGoPlanLimitsBtn')?.addEventListener('click', () => navigate('plan'));
  rootEl.querySelector('#ovAddTxBtn')?.addEventListener('click', () => openQuickAdd({}));
  rootEl.querySelector('#ovEmptyAddTxBtn')?.addEventListener('click', () => openQuickAdd({}));
  rootEl.querySelector('#ovViewAllTxBtn')?.addEventListener('click', () => navigate('transactions'));

  const txMap = new Map(recentTxs.map((t) => [t.id, t]));
  rootEl.querySelectorAll('[data-ov-edit-tx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = txMap.get(btn.dataset.ovEditTx);
      if (found) openTransactionModal({ tx: found });
    });
  });
}
