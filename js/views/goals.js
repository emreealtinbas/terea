/**
 * js/views/goals.js
 * Birikim hedefleri. Harcama limitleri Bütçe sayfasındaki plan kalemlerinden gelir.
 */

import {
  getState,
  addSavingsGoal,
  updateSavingsGoal,
  contributeSavingsGoal,
  deleteSavingsGoal,
} from '../state.js';

import {
  escapeHtml,
  formatTL,
  formatDateTR,
  icon,
  CATEGORY_COLOR_OPTIONS,
  openModal,
  showToast,
  renderEmptyState,
} from '../ui.js';

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function safeColor(color, fallback = '#28B982') {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function hexToRgba(hex, alpha = 0.14) {
  const safe = safeColor(hex, '#28B982').slice(1);
  let r = 40;
  let g = 185;
  let b = 130;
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

function parseAmountInput(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string') return NaN;
  let s = raw.trim().replace(/\s+/g, '').replace(/[₺tTlL]/g, '');
  if (!s) return NaN;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    s = parts.length === 2 ? `${parts[0]}.${parts[1]}` : s.replace(/,/g, '');
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    }
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : NaN;
}

function formatEditableAmount(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '';
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
}

function getMonthsBetweenTodayAnd(deadlineStr) {
  if (!DATE_RE.test(deadlineStr)) return null;
  const [ty, tm, td] = deadlineStr.split('-').map(Number);
  const target = new Date(ty, tm - 1, td);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (target <= today) return 0;

  let months = (target.getFullYear() - today.getFullYear()) * 12 + (target.getMonth() - today.getMonth());
  if (target.getDate() > today.getDate()) {
    months += 0.5;
  }
  return Math.max(1, Math.ceil(months));
}

// ============================================================================
// SAVINGS GOAL MODALS
// ============================================================================

function openSavingsGoalModal(goal = null) {
  const isEdit = Boolean(goal && goal.id);
  let selectedColor = safeColor(goal?.color, CATEGORY_COLOR_OPTIONS[0]);

  const bodyHtml = `
    <form id="goalModalForm" class="stack-md" novalidate>
      <div class="field">
        <label class="field-label" for="goalTitleInput">Hedef Başlığı</label>
        <input
          id="goalTitleInput"
          type="text"
          class="input"
          maxlength="60"
          value="${escapeHtml(goal?.title || '')}"
          placeholder="Örn: Acil Durum Fonu, Tatil, MacBook"
          required
        />
      </div>

      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="goalTargetInput">Hedef Tutar</label>
          <div class="input-group">
            <input
              id="goalTargetInput"
              type="text"
              inputmode="decimal"
              class="input mono"
              value="${escapeHtml(goal ? formatEditableAmount(goal.targetAmount) : '')}"
              placeholder="50000"
              required
            />
            <span class="input-group-addon">₺</span>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="goalCurrentInput">Mevcut Birikim</label>
          <div class="input-group">
            <input
              id="goalCurrentInput"
              type="text"
              inputmode="decimal"
              class="input mono"
              value="${escapeHtml(goal && goal.currentAmount > 0 ? formatEditableAmount(goal.currentAmount) : '0')}"
              placeholder="0"
            />
            <span class="input-group-addon">₺</span>
          </div>
        </div>
      </div>

      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="goalDeadlineInput">Hedef Tarih (İsteğe bağlı)</label>
          <input
            id="goalDeadlineInput"
            type="date"
            class="input mono"
            value="${escapeHtml(goal?.deadline || '')}"
          />
        </div>

        <div class="field">
          <span class="field-label">Hedef Rengi</span>
          <div class="row-gap wrap" style="gap:8px;padding-top:6px;">
            ${CATEGORY_COLOR_OPTIONS.slice(0, 8).map((hex) => `
              <button
                type="button"
                class="color-swatch ${hex.toLowerCase() === selectedColor.toLowerCase() ? 'is-selected' : ''}"
                data-goal-color="${hex}"
                style="background-color:${hex};"
                aria-label="Renk ${hex}"
              ></button>
            `).join('')}
          </div>
        </div>
      </div>

      <p id="goalModalError" class="hidden" style="font-size:var(--text-xs);color:var(--accent-expense);font-weight:600;"></p>

      <div class="row-gap" style="justify-content:flex-end;padding-top:var(--space-3);border-top:1px solid var(--border-subtle);">
        <button type="button" id="goalCancelBtn" class="btn btn-secondary">İptal</button>
        <button type="submit" class="btn btn-primary">
          ${icon('check', 16)}
          <span>${isEdit ? 'Güncelle' : 'Hedefi Oluştur'}</span>
        </button>
      </div>
    </form>
  `;

  openModal({
    title: isEdit ? 'Birikim Hedefini Düzenle' : 'Yeni Birikim Hedefi Ekle',
    bodyHtml,
    width: '500px',
    onMount: (bodyEl, closeFn) => {
      const form = bodyEl.querySelector('#goalModalForm');
      const titleInput = bodyEl.querySelector('#goalTitleInput');
      const targetInput = bodyEl.querySelector('#goalTargetInput');
      const currentInput = bodyEl.querySelector('#goalCurrentInput');
      const deadlineInput = bodyEl.querySelector('#goalDeadlineInput');
      const errorEl = bodyEl.querySelector('#goalModalError');

      bodyEl.querySelectorAll('[data-goal-color]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedColor = btn.dataset.goalColor || CATEGORY_COLOR_OPTIONS[0];
          bodyEl.querySelectorAll('[data-goal-color]').forEach((b) => {
            b.classList.toggle('is-selected', b === btn);
          });
        });
      });

      bodyEl.querySelector('#goalCancelBtn')?.addEventListener('click', closeFn);

      form?.addEventListener('submit', (evt) => {
        evt.preventDefault();
        const title = (titleInput?.value || '').trim();
        const targetAmount = parseAmountInput(targetInput?.value || '');
        const rawCur = (currentInput?.value || '').trim();
        const currentAmount = rawCur === '' ? 0 : parseAmountInput(rawCur);
        const deadline = (deadlineInput?.value || '').trim();

        if (!title) {
          if (errorEl) {
            errorEl.textContent = 'Lütfen hedef için bir başlık girin.';
            errorEl.classList.remove('hidden');
          }
          titleInput?.focus();
          return;
        }
        if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
          if (errorEl) {
            errorEl.textContent = 'Hedef tutarı 0\'dan büyük olmalıdır.';
            errorEl.classList.remove('hidden');
          }
          targetInput?.focus();
          return;
        }
        if (!Number.isFinite(currentAmount) || currentAmount < 0) {
          if (errorEl) {
            errorEl.textContent = 'Mevcut birikim tutarı geçersiz.';
            errorEl.classList.remove('hidden');
          }
          currentInput?.focus();
          return;
        }
        if (deadline && !DATE_RE.test(deadline)) {
          if (errorEl) {
            errorEl.textContent = 'Lütfen geçerli bir tarih girin.';
            errorEl.classList.remove('hidden');
          }
          deadlineInput?.focus();
          return;
        }

        const payload = {
          title,
          targetAmount: Math.round(targetAmount * 100) / 100,
          currentAmount: Math.round(currentAmount * 100) / 100,
          deadline,
          color: selectedColor,
        };

        if (isEdit) {
          updateSavingsGoal(goal.id, payload);
          closeFn();
          showToast('Birikim hedefi güncellendi', { type: 'success' });
        } else {
          addSavingsGoal(payload);
          closeFn();
          showToast('Yeni birikim hedefi oluşturuldu', { type: 'success' });
        }
      });

      requestAnimationFrame(() => titleInput?.focus());
    },
  });
}

function openContributeGoalModal(goal) {
  if (!goal) return;
  const remaining = Math.max(0, (Number(goal.targetAmount) || 0) - (Number(goal.currentAmount) || 0));

  const bodyHtml = `
    <form id="contributeGoalForm" class="stack-md" novalidate>
      <div style="padding:12px 14px;border-radius:var(--radius-md);background:var(--bg-surface-2);border:1px solid var(--border-subtle);">
        <div style="font-size:var(--text-sm);font-weight:700;color:var(--text-primary);">${escapeHtml(goal.title)}</div>
        <div class="row-between" style="font-size:var(--text-xs);color:var(--text-secondary);margin-top:4px;">
          <span>Mevcut: <strong class="mono">${escapeHtml(formatTL(goal.currentAmount))}</strong> / ${escapeHtml(formatTL(goal.targetAmount))}</span>
          <span>Kalan: <strong class="mono">${escapeHtml(formatTL(remaining))}</strong></span>
        </div>
      </div>

      <div class="field">
        <span class="field-label">Hızlı Ekle</span>
        <div class="row-gap wrap" style="gap:var(--space-2);">
          ${[250, 500, 1000, 2500].map((amt) => `
            <button type="button" class="pill-btn mono" data-quick-contrib="${amt}">+${formatTL(amt)}</button>
          `).join('')}
          ${remaining > 0 ? `<button type="button" class="pill-btn mono" data-quick-contrib="${remaining}">Tamamla (${formatTL(remaining)})</button>` : ''}
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="contribAmountInput">Eklenecek Tutar</label>
        <div class="input-group">
          <input
            id="contribAmountInput"
            type="text"
            inputmode="decimal"
            class="input mono"
            placeholder="Örn: 500"
            style="height:48px;font-size:1.125rem;font-weight:700;"
            required
          />
          <span class="input-group-addon">₺</span>
        </div>
      </div>

      <p id="contribError" class="hidden" style="font-size:var(--text-xs);color:var(--accent-expense);font-weight:600;"></p>

      <div class="row-gap" style="justify-content:flex-end;padding-top:var(--space-3);border-top:1px solid var(--border-subtle);">
        <button type="button" id="contribCancelBtn" class="btn btn-secondary">İptal</button>
        <button type="submit" class="btn btn-primary">
          ${icon('plus', 16)}
          <span>Birikime Ekle</span>
        </button>
      </div>
    </form>
  `;

  openModal({
    title: 'Hedefe Para Ekle',
    bodyHtml,
    width: '450px',
    onMount: (bodyEl, closeFn) => {
      const form = bodyEl.querySelector('#contributeGoalForm');
      const input = bodyEl.querySelector('#contribAmountInput');
      const errorEl = bodyEl.querySelector('#contribError');

      bodyEl.querySelectorAll('[data-quick-contrib]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.quickContrib);
          if (Number.isFinite(val) && val > 0 && input) {
            input.value = formatEditableAmount(val);
            errorEl?.classList.add('hidden');
          }
        });
      });

      bodyEl.querySelector('#contribCancelBtn')?.addEventListener('click', closeFn);

      form?.addEventListener('submit', (evt) => {
        evt.preventDefault();
        const delta = parseAmountInput(input?.value || '');
        if (!Number.isFinite(delta) || delta <= 0) {
          if (errorEl) {
            errorEl.textContent = 'Lütfen 0\'dan büyük geçerli bir tutar girin.';
            errorEl.classList.remove('hidden');
          }
          input?.focus();
          return;
        }
        contributeSavingsGoal(goal.id, Math.round(delta * 100) / 100);
        closeFn();
        showToast(`"${goal.title}" hedefine ${formatTL(delta)} eklendi`, { type: 'success' });
      });

      requestAnimationFrame(() => input?.focus());
    },
  });
}

// ============================================================================
// MAIN GOALS VIEW
// ============================================================================

export function renderGoals(rootEl, ctx = {}) {
  if (!rootEl) return;

  const state = getState();

  const savingsGoals = Array.isArray(state.savingsGoals) ? state.savingsGoals : [];

  const savingsGoalsHtml = savingsGoals.length > 0
    ? `
      <div class="grid-2 stagger">
        ${savingsGoals.map((goal) => {
          const target = Math.max(0, Number(goal.targetAmount) || 0);
          const current = Math.max(0, Number(goal.currentAmount) || 0);
          const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
          const remaining = Math.max(0, target - current);
          const col = safeColor(goal.color);
          const isCompleted = target > 0 && current >= target;
          const monthsLeft = goal.deadline ? getMonthsBetweenTodayAnd(goal.deadline) : null;
          const monthlyNeeded = monthsLeft && monthsLeft > 0 && remaining > 0
            ? Math.ceil(remaining / monthsLeft)
            : null;

          return `
            <article class="card card-interactive stack-md">
              <div class="row-between" style="align-items:flex-start;">
                <div class="row-gap" style="min-width:0;gap:10px;">
                  <div
                    class="tx-icon"
                    style="color:${col};background-color:${hexToRgba(col, 0.14)};border-color:${hexToRgba(col, 0.28)};"
                  >
                    ${icon(isCompleted ? 'check' : 'target', 18)}
                  </div>
                  <div style="min-width:0;">
                    <div class="card-title truncate">${escapeHtml(goal.title)}</div>
                    <div style="font-size:var(--text-xs);color:var(--text-secondary);margin-top:2px;">
                      ${goal.deadline
                        ? `Hedef Tarih: <strong class="mono">${escapeHtml(formatDateTR(goal.deadline))}</strong>`
                        : 'Süresiz birikim hedefi'
                      }
                    </div>
                  </div>
                </div>
                <span class="badge ${isCompleted ? 'badge-income' : 'badge-primary'} mono">%${pct}</span>
              </div>

              <div class="stack-sm">
                <div class="row-between" style="font-size:var(--text-xs);">
                  <span class="mono" style="font-weight:700;color:var(--text-primary);font-size:var(--text-sm);">
                    ${escapeHtml(formatTL(current))}
                  </span>
                  <span class="mono" style="color:var(--text-secondary);">
                    Hedef: ${escapeHtml(formatTL(target))}
                  </span>
                </div>
                <div class="progress-track" style="height:10px;">
                  <div
                    class="progress-fill"
                    style="width:${pct}%;background-color:${isCompleted ? 'var(--accent-income)' : col};"
                  ></div>
                </div>
                <div class="row-between wrap" style="font-size:var(--text-xs);color:var(--text-muted);">
                  <span>
                    ${isCompleted
                      ? '<strong style="color:var(--accent-income);">Hedef tamamlandı!</strong>'
                      : `Kalan: <strong class="mono" style="color:var(--text-secondary);">${escapeHtml(formatTL(remaining))}</strong>`
                    }
                  </span>
                  ${monthlyNeeded ? `<span>Aylık önerilen: <strong class="mono" style="color:var(--text-primary);">${escapeHtml(formatTL(monthlyNeeded))}</strong></span>` : ''}
                </div>
              </div>

              <div class="row-between wrap" style="padding-top:var(--space-2);border-top:1px solid var(--border-subtle);gap:var(--space-2);">
                <div class="row-gap wrap" style="gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" data-contrib-goal="${escapeHtml(goal.id)}">
                    ${icon('plus', 14)}
                    <span>Para Ekle</span>
                  </button>
                  <button type="button" class="pill-btn mono" data-fast-contrib="${escapeHtml(goal.id)}" data-fast-amt="250">+250</button>
                  <button type="button" class="pill-btn mono" data-fast-contrib="${escapeHtml(goal.id)}" data-fast-amt="500">+500</button>
                  <button type="button" class="pill-btn mono" data-fast-contrib="${escapeHtml(goal.id)}" data-fast-amt="1000">+1.000</button>
                </div>
                <div class="row-gap" style="gap:4px;">
                  <button
                    type="button"
                    class="icon-btn"
                    data-edit-goal="${escapeHtml(goal.id)}"
                    aria-label="Hedefi düzenle"
                    title="Düzenle"
                    style="width:32px;height:32px;"
                  >${icon('edit', 14)}</button>
                  <button
                    type="button"
                    class="icon-btn"
                    data-delete-goal="${escapeHtml(goal.id)}"
                    aria-label="Hedefi sil"
                    title="Sil"
                    style="width:32px;height:32px;color:var(--accent-expense);"
                  >${icon('trash', 14)}</button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `
    : renderEmptyState({
        iconName: 'target',
        title: 'Henüz birikim hedefi eklenmedi',
        description: 'Acil durum fonu, tatil veya yeni bir ekipman için hedef tutar belirle; birikimlerini adım adım takip et.',
        actionHtml: '<button type="button" id="goalsEmptyAddSavingsBtn" class="btn btn-primary btn-sm">+ Tasarruf Hedefi Ekle</button>',
      });

  rootEl.innerHTML = `
    <div class="stack-lg anim-enter" data-goals-view="1">
      <!-- SECTION C: Savings Goals -->
      <section class="stack-md">
        <div class="row-between wrap">
          <div>
            <h2 class="card-title">Birikim hedefleri</h2>
            <p class="card-subtitle">Biriktirdiğin parayı hedeflere ekle, ilerlemeyi gör. Harcama limitleri Bütçe sayfasında.</p>
          </div>
          <button type="button" id="addSavingsGoalBtn" class="btn btn-primary btn-sm">
            ${icon('plus', 15)}
            <span>Tasarruf Hedefi Ekle</span>
          </button>
        </div>

        ${savingsGoalsHtml}

      </section>
    </div>
  `;

  // Bind Section C events
  rootEl.querySelector('#addSavingsGoalBtn')?.addEventListener('click', () => openSavingsGoalModal(null));
  rootEl.querySelector('#goalsEmptyAddSavingsBtn')?.addEventListener('click', () => openSavingsGoalModal(null));

  const goalById = new Map(savingsGoals.map((g) => [g.id, g]));

  rootEl.querySelectorAll('[data-contrib-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = goalById.get(btn.dataset.contribGoal);
      if (found) openContributeGoalModal(found);
    });
  });

  rootEl.querySelectorAll('[data-fast-contrib]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const goalId = btn.dataset.fastContrib;
      const amt = Number(btn.dataset.fastAmt) || 0;
      const found = goalById.get(goalId);
      if (found && amt > 0) {
        contributeSavingsGoal(goalId, amt);
        showToast(`"${found.title}" hedefine +${formatTL(amt)} eklendi`, { type: 'success' });
      }
    });
  });

  rootEl.querySelectorAll('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = goalById.get(btn.dataset.editGoal);
      if (found) openSavingsGoalModal(found);
    });
  });

  rootEl.querySelectorAll('[data-delete-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const goalId = btn.dataset.deleteGoal;
      if (deleteSavingsGoal(goalId)) {
        showToast('Birikim hedefi silindi', { type: 'warn' });
      }
    });
  });
}
