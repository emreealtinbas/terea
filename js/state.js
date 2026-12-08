/**
 * js/state.js
 * Merkezi durum yönetimi, migrasyon ve finans seçicileri
 */

export const STATE_VERSION = 6;
export const THEMES = ['retro', 'dark', 'light'];

export const DEFAULT_CATEGORIES = [
  // Expenses — kredi kartı ekstresi analizindeki kategorilerle uyumlu
  { id: 'market', name: 'Market', type: 'expense', icon: 'cart', color: '#10B981' },
  { id: 'kafe_restoran', name: 'Kafe & Restoran', type: 'expense', icon: 'utensils', color: '#F59E0B' },
  { id: 'yemek_siparisi', name: 'Yemek Siparişi', type: 'expense', icon: 'utensils', color: '#FB923C' },
  { id: 'tekel_bar', name: 'Tekel / Bar / Pub', type: 'expense', icon: 'flame', color: '#EF4444' },
  { id: 'faturalar', name: 'Faturalar', type: 'expense', icon: 'home', color: '#0EA5E9' },
  { id: 'ulasim', name: 'Ulaşım', type: 'expense', icon: 'car', color: '#14B8A6' },
  { id: 'motosiklet', name: 'Motosiklet', type: 'expense', icon: 'car', color: '#8B5CF6' },
  { id: 'saglik', name: 'Sağlık & Bakım', type: 'expense', icon: 'heart', color: '#F43F5E' },
  { id: 'giyim', name: 'Giyim & Online', type: 'expense', icon: 'bag', color: '#EC4899' },
  { id: 'nikotin', name: 'Nikotin', type: 'expense', icon: 'flame', color: '#A16207' },
  { id: 'abonelik', name: 'Abonelik & Dijital', type: 'expense', icon: 'repeat', color: '#06B6D4' },
  { id: 'eglence', name: 'Eğlence', type: 'expense', icon: 'sparkles', color: '#F97316' },
  { id: 'kisi_pos', name: 'Kişi Adına POS', type: 'expense', icon: 'wallet', color: '#94A3B8' },
  { id: 'yeme_icme', name: 'Yeme-İçme (eski)', type: 'expense', icon: 'utensils', color: '#D97706' },
  { id: 'egitim', name: 'Eğitim & Teknoloji', type: 'expense', icon: 'laptop', color: '#3B82F6' },
  { id: 'diger_gider', name: 'Diğer Gider', type: 'expense', icon: 'tag', color: '#64748B' },
  // Incomes
  { id: 'ek_gelir', name: 'Ek Gelir / Freelance', type: 'income', icon: 'briefcase', color: '#10B981' },
  { id: 'yatirim', name: 'Yatırım / Faiz', type: 'income', icon: 'trending', color: '#0EA5E9' },
  { id: 'iade', name: 'İade / Hediye', type: 'income', icon: 'gift', color: '#14B8A6' },
];

export const PLAN_GROUPS = ['need', 'want'];

/**
 * Bütçe planı: gelirden ayrılan aylık harcama kalemleri. Boş başlar; kişisel
 * rakamlar repoda tutulmaz, yalnızca bu cihazın tarayıcısında saklanır.
 * Gelir tek yerde tutulur: profile.monthlyFixedIncome.
 */
export function createDefaultPlan() {
  return { items: [] };
}

const VALID_PAYMENT_METHODS = new Set(['card', 'cash', 'transfer']);
const DATE_STR_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_STR_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

function toFiniteNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toNonNegativeNumber(value, fallback = 0) {
  const num = toFiniteNumber(value, fallback);
  return num >= 0 ? num : fallback;
}

function toPositiveNumber(value, fallback = 1) {
  const num = toFiniteNumber(value, fallback);
  return num > 0 ? num : fallback;
}

function toClampedInt(value, min, max, fallback) {
  const num = toFiniteNumber(value, fallback);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
}

function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function isValidDateStr(str) {
  if (typeof str !== 'string' || !DATE_STR_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function isValidMonthStr(str) {
  return typeof str === 'string' && MONTH_STR_RE.test(str);
}

function getDaysCountInMonth(ym) {
  const safeYm = isValidMonthStr(ym) ? ym : getCurrentMonthStr();
  const [y, m] = safeYm.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function formatCurrencyInline(amount) {
  return `${new Intl.NumberFormat('tr-TR').format(Math.round(amount))} TL`;
}

// ============================================================================
// DATE HELPERS (EXPORTED)
// ============================================================================

export function getLocalDateStr(dateObj = new Date()) {
  const d = dateObj instanceof Date && !Number.isNaN(dateObj.getTime())
    ? dateObj
    : new Date(typeof dateObj === 'number' || typeof dateObj === 'string' ? dateObj : Date.now());
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const y = safeDate.getFullYear();
  const m = String(safeDate.getMonth() + 1).padStart(2, '0');
  const day = String(safeDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentMonthStr(dateObj = new Date()) {
  return getLocalDateStr(dateObj).slice(0, 7);
}

export function getMonthDays(ym) {
  const safeYm = isValidMonthStr(ym) ? ym : getCurrentMonthStr();
  const daysCount = getDaysCountInMonth(safeYm);
  const list = [];
  for (let day = 1; day <= daysCount; day++) {
    list.push(`${safeYm}-${String(day).padStart(2, '0')}`);
  }
  return list;
}

export function getPrevMonthStr(ym) {
  const safeYm = isValidMonthStr(ym) ? ym : getCurrentMonthStr();
  const [y, m] = safeYm.split('-').map(Number);
  if (m === 1) {
    return `${y - 1}-12`;
  }
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

function shiftMonthStr(ym, delta) {
  const safeYm = isValidMonthStr(ym) ? ym : getCurrentMonthStr();
  const safeDelta = Math.trunc(toFiniteNumber(delta, 0));
  const [y, m] = safeYm.split('-').map(Number);
  const dt = new Date(y, m - 1 + safeDelta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

// ============================================================================
// DEFAULT STATE & NORMALIZATION / MIGRATION
// ============================================================================

export function createDefaultState() {
  const now = Date.now();
  return {
    version: STATE_VERSION,
    profile: {
      monthlyFixedIncome: 0,
      incomePayday: 1,
      currency: 'TRY',
      theme: 'retro',
    },
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    transactions: [],
    recurring: [],
    savingsGoals: [],
    plan: createDefaultPlan(),
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeCategory(rawCat) {
  if (!rawCat || typeof rawCat !== 'object') return null;
  const name = typeof rawCat.name === 'string' ? rawCat.name.trim() : '';
  const id = typeof rawCat.id === 'string' ? rawCat.id.trim() : '';
  if (!name || !id) return null;
  return {
    id,
    name,
    type: rawCat.type === 'income' ? 'income' : 'expense',
    icon: typeof rawCat.icon === 'string' && rawCat.icon.trim() ? rawCat.icon.trim() : 'tag',
    color: typeof rawCat.color === 'string' && rawCat.color.trim() ? rawCat.color.trim() : '#64748B',
  };
}

function normalizeTransaction(rawTx) {
  if (!rawTx || typeof rawTx !== 'object') return null;
  const type = rawTx.type === 'income' ? 'income' : 'expense';
  const amount = toNonNegativeNumber(rawTx.amount, NaN);
  if (!Number.isFinite(amount)) return null;

  let dateStr = isValidDateStr(rawTx.dateStr) ? rawTx.dateStr : '';
  if (!dateStr && Number.isFinite(Number(rawTx.createdAt))) {
    dateStr = getLocalDateStr(new Date(Number(rawTx.createdAt)));
  }
  if (!dateStr) {
    dateStr = getLocalDateStr();
  }

  const defaultCat = type === 'income' ? 'ek_gelir' : 'diger_gider';
  const categoryId = typeof rawTx.categoryId === 'string' && rawTx.categoryId.trim()
    ? rawTx.categoryId.trim()
    : defaultCat;

  const normalized = {
    id: typeof rawTx.id === 'string' && rawTx.id.trim() ? rawTx.id.trim() : generateId('tx'),
    type,
    amount,
    categoryId,
    dateStr,
    note: typeof rawTx.note === 'string' ? rawTx.note.trim() : '',
    paymentMethod: VALID_PAYMENT_METHODS.has(rawTx.paymentMethod) ? rawTx.paymentMethod : 'card',
    createdAt: toPositiveNumber(rawTx.createdAt, Date.now()),
  };

  if (typeof rawTx.recurringId === 'string' && rawTx.recurringId.trim()) {
    normalized.recurringId = rawTx.recurringId.trim();
  }

  return normalized;
}

function normalizeRecurring(rawRec) {
  if (!rawRec || typeof rawRec !== 'object') return null;
  const type = rawRec.type === 'income' ? 'income' : 'expense';
  const amount = toNonNegativeNumber(rawRec.amount, NaN);
  if (!Number.isFinite(amount)) return null;

  const defaultCat = type === 'income' ? 'ek_gelir' : 'abonelik';
  return {
    id: typeof rawRec.id === 'string' && rawRec.id.trim() ? rawRec.id.trim() : generateId('rec'),
    title: typeof rawRec.title === 'string' && rawRec.title.trim() ? rawRec.title.trim() : 'Düzenli İşlem',
    amount,
    categoryId: typeof rawRec.categoryId === 'string' && rawRec.categoryId.trim()
      ? rawRec.categoryId.trim()
      : defaultCat,
    dayOfMonth: toClampedInt(rawRec.dayOfMonth, 1, 31, 1),
    type,
    active: typeof rawRec.active === 'boolean' ? rawRec.active : true,
  };
}

function normalizeSavingsGoal(rawGoal) {
  if (!rawGoal || typeof rawGoal !== 'object') return null;
  const title = typeof rawGoal.title === 'string' ? rawGoal.title.trim() : '';
  const targetAmount = toNonNegativeNumber(rawGoal.targetAmount, 0);
  const currentAmount = toNonNegativeNumber(rawGoal.currentAmount, 0);
  return {
    id: typeof rawGoal.id === 'string' && rawGoal.id.trim() ? rawGoal.id.trim() : generateId('goal'),
    title: title || 'Birikim Hedefi',
    targetAmount,
    currentAmount,
    deadline: isValidDateStr(rawGoal.deadline) ? rawGoal.deadline : '',
    color: typeof rawGoal.color === 'string' && rawGoal.color.trim() ? rawGoal.color.trim() : '#10B981',
    createdAt: toPositiveNumber(rawGoal.createdAt, Date.now()),
  };
}

function normalizePlanItem(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
  if (!name) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `p_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    group: PLAN_GROUPS.includes(raw.group) ? raw.group : 'want',
    amount: toNonNegativeNumber(raw.amount, 0),
    categoryIds: Array.isArray(raw.categoryIds)
      ? raw.categoryIds.filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim())
      : [],
    weekly: Boolean(raw.weekly),
  };
}

export function normalizePlan(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createDefaultPlan();
  const seen = new Set();
  const items = Array.isArray(raw.items)
    ? raw.items.map(normalizePlanItem).filter((it) => {
      if (!it || seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    })
    : [];
  return { items };
}

export function normalizeAndMigrateState(raw, { keepFigures = false } = {}) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return def;
  }

  // Profile
  const rawProfile = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
  // v6: eski sürümlerin hazır doldurduğu gelir ve plan kalemleri bir kez temizlenir.
  // Elle geri yüklenen yedekte (keepFigures) silinmez: o rakamlar kullanıcının kendi dosyasındadır.
  const isPreV6 = !keepFigures && Number(raw.version || 0) < 6;
  const profile = {
    monthlyFixedIncome: isPreV6 ? 0 : toNonNegativeNumber(rawProfile.monthlyFixedIncome || (keepFigures && raw.plan?.income), 0),
    incomePayday: toClampedInt(rawProfile.incomePayday, 1, 31, 1),
    currency: typeof rawProfile.currency === 'string' && rawProfile.currency.trim()
      ? rawProfile.currency.trim().toUpperCase()
      : 'TRY',
    // v5: varsayılan tema 'retro'. Eski varsayılan 'dark' olan kayıtlar bir kez retro'ya geçer.
    theme: THEMES.includes(rawProfile.theme)
      ? (rawProfile.theme === 'dark' && Number(raw.version || 0) < 5 ? 'retro' : rawProfile.theme)
      : 'retro',
  };

  // Categories
  let categories = def.categories;
  if (Array.isArray(raw.categories) && raw.categories.length > 0) {
    const seenIds = new Set();
    const validCats = [];
    for (const c of raw.categories) {
      const norm = normalizeCategory(c);
      if (norm && !seenIds.has(norm.id)) {
        seenIds.add(norm.id);
        validCats.push(norm);
      }
    }
    if (validCats.length > 0) {
      categories = validCats;
    }
  }

  // v3 -> v4: plan yoksa yeni varsayılan kategorileri (kafe, yemek siparişi, tekel/bar, motosiklet, nikotin...) ekle
  if (!raw.plan) {
    const have = new Set(categories.map((c) => c.id));
    const missing = DEFAULT_CATEGORIES.filter((c) => !have.has(c.id) && c.id !== 'yeme_icme');
    if (missing.length) {
      categories = [...categories, ...missing.map((c) => ({ ...c }))];
    }
  }

  // Transactions
  const transactions = Array.isArray(raw.transactions)
    ? raw.transactions.map(normalizeTransaction).filter(Boolean)
    : [];

  // Recurring
  const recurring = Array.isArray(raw.recurring)
    ? raw.recurring.map(normalizeRecurring).filter(Boolean)
    : [];

  // Savings Goals
  const savingsGoals = Array.isArray(raw.savingsGoals)
    ? raw.savingsGoals.map(normalizeSavingsGoal).filter(Boolean)
    : [];

  return {
    version: STATE_VERSION,
    profile,
    categories,
    transactions,
    recurring,
    savingsGoals,
    plan: isPreV6 ? createDefaultPlan() : normalizePlan(raw.plan),
    createdAt: toPositiveNumber(raw.createdAt, def.createdAt),
    updatedAt: toPositiveNumber(raw.updatedAt, def.updatedAt),
  };
}

// ============================================================================
// REACTIVE STORE CORE
// ============================================================================

let state = createDefaultState();
let selectedMonth = getCurrentMonthStr();
const listeners = new Set();
let onStateCommitHook = null;

function notifyListeners(meta = {}) {
  const payload = { selectedMonth, ...meta };
  for (const fn of listeners) {
    try {
      fn(state, payload);
    } catch (err) {
      console.error('State listener hatası:', err);
    }
  }
}

function commit({ silent = false, fromRemote = false } = {}) {
  if (!fromRemote) {
    state.updatedAt = Date.now();
  }
  if (!silent) {
    notifyListeners({ fromRemote });
  }
  if (!fromRemote && typeof onStateCommitHook === 'function') {
    try {
      onStateCommitHook(state, { fromRemote, silent });
    } catch (err) {
      console.error('State commit hook hatası:', err);
    }
  }
}

export function getState() {
  return state;
}

export function subscribe(fn) {
  if (typeof fn !== 'function') {
    return () => {};
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function registerCommitHook(fn) {
  onStateCommitHook = typeof fn === 'function' ? fn : null;
}

export function setState(nextState, options = {}) {
  const { silent = false, fromRemote = false } = options || {};
  const resolved = typeof nextState === 'function' ? nextState(state) : nextState;
  state = normalizeAndMigrateState(resolved);

  if (fromRemote) {
    if (!silent) {
      notifyListeners({ fromRemote: true });
    }
  } else {
    commit({ silent, fromRemote: false });
  }
  return state;
}

export function getSelectedMonth() {
  return selectedMonth;
}

export function setSelectedMonth(ym) {
  if (!isValidMonthStr(ym)) return selectedMonth;
  if (selectedMonth !== ym) {
    selectedMonth = ym;
    notifyListeners({ monthChanged: true });
  }
  return selectedMonth;
}

export function shiftSelectedMonth(delta) {
  const safeDelta = Math.trunc(toFiniteNumber(delta, 0));
  if (safeDelta === 0) return selectedMonth;
  selectedMonth = shiftMonthStr(selectedMonth, safeDelta);
  notifyListeners({ monthChanged: true });
  return selectedMonth;
}

export function resetSelectedMonthToCurrent() {
  const current = getCurrentMonthStr();
  if (selectedMonth !== current) {
    selectedMonth = current;
    notifyListeners({ monthChanged: true });
  }
  return selectedMonth;
}

// ============================================================================
// CRUD ACTIONS
// ============================================================================

export function updateProfile(partial) {
  if (!partial || typeof partial !== 'object') return state.profile;
  const next = { ...state.profile };
  if (partial.monthlyFixedIncome !== undefined) {
    next.monthlyFixedIncome = toNonNegativeNumber(partial.monthlyFixedIncome, next.monthlyFixedIncome);
  }
  if (partial.incomePayday !== undefined) {
    next.incomePayday = toClampedInt(partial.incomePayday, 1, 31, next.incomePayday);
  }
  if (typeof partial.currency === 'string' && partial.currency.trim()) {
    next.currency = partial.currency.trim().toUpperCase();
  }
  if (THEMES.includes(partial.theme)) {
    next.theme = partial.theme;
  }
  state.profile = next;
  commit();
  return state.profile;
}

export function addTransaction(tx) {
  const normalized = normalizeTransaction({
    ...(tx && typeof tx === 'object' ? tx : {}),
    id: tx && typeof tx.id === 'string' && tx.id.trim() ? tx.id.trim() : generateId('tx'),
    createdAt: tx && Number.isFinite(Number(tx.createdAt)) ? Number(tx.createdAt) : Date.now(),
  });
  if (!normalized) return null;
  state.transactions.push(normalized);
  commit();
  return normalized;
}

export function updateTransaction(id, partial) {
  if (!id || !partial || typeof partial !== 'object') return null;
  const idx = state.transactions.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const current = state.transactions[idx];
  const updated = normalizeTransaction({
    ...current,
    ...partial,
    id: current.id,
    createdAt: current.createdAt,
  });
  if (!updated) return null;
  state.transactions[idx] = updated;
  commit();
  return updated;
}

export function deleteTransaction(id) {
  const idx = state.transactions.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const [removed] = state.transactions.splice(idx, 1);
  commit();
  return removed;
}

export function restoreTransaction(tx) {
  const normalized = normalizeTransaction(tx);
  if (!normalized) return null;
  const existingIdx = state.transactions.findIndex((t) => t.id === normalized.id);
  if (existingIdx !== -1) {
    state.transactions[existingIdx] = normalized;
  } else {
    state.transactions.push(normalized);
  }
  commit();
  return normalized;
}

export function addCategory(cat) {
  if (!cat || typeof cat !== 'object') return null;
  const name = typeof cat.name === 'string' ? cat.name.trim() : '';
  if (!name) return null;

  let id = typeof cat.id === 'string' && cat.id.trim()
    ? cat.id.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
    : name.toLowerCase()
        .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
        .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || generateId('cat');

  if (state.categories.some((c) => c.id === id)) {
    id = `${id}_${Math.random().toString(36).slice(2, 5)}`;
  }

  const normalized = normalizeCategory({
    id,
    name,
    type: cat.type === 'income' ? 'income' : 'expense',
    icon: cat.icon || 'tag',
    color: cat.color || '#64748B',
  });
  if (!normalized) return null;
  state.categories.push(normalized);
  commit();
  return normalized;
}

export function updateCategory(id, partial) {
  if (!id || !partial || typeof partial !== 'object') return null;
  const idx = state.categories.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const current = state.categories[idx];
  const updated = normalizeCategory({
    ...current,
    ...partial,
    id: current.id,
  });
  if (!updated) return null;
  state.categories[idx] = updated;
  commit();
  return updated;
}

export function deleteCategory(id) {
  const idx = state.categories.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  state.categories.splice(idx, 1);
  // Silinen kategoriye bağlı plan kalemlerinden bağı kaldır
  state.plan.items = state.plan.items.map((it) => ({ ...it, categoryIds: it.categoryIds.filter((c) => c !== id) }));
  commit();
  return true;
}

export function addRecurring(item) {
  if (!item || typeof item !== 'object') return null;
  const normalized = normalizeRecurring({
    ...item,
    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : generateId('rec'),
  });
  if (!normalized) return null;
  state.recurring.push(normalized);
  commit();
  return normalized;
}

export function updateRecurring(id, partial) {
  if (!id || !partial || typeof partial !== 'object') return null;
  const idx = state.recurring.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const current = state.recurring[idx];
  const updated = normalizeRecurring({
    ...current,
    ...partial,
    id: current.id,
  });
  if (!updated) return null;
  state.recurring[idx] = updated;
  commit();
  return updated;
}

export function deleteRecurring(id) {
  const idx = state.recurring.findIndex((r) => r.id === id);
  if (idx === -1) return false;
  state.recurring.splice(idx, 1);
  commit();
  return true;
}

export function applyRecurringToMonth(id, ym = selectedMonth) {
  const safeYm = isValidMonthStr(ym) ? ym : selectedMonth;
  const item = state.recurring.find((r) => r.id === id);
  if (!item) return null;

  // Prevent duplicate in same month via recurringId + ym check
  const monthPrefix = `${safeYm}-`;
  const alreadyApplied = state.transactions.some(
    (t) => t.recurringId === item.id && typeof t.dateStr === 'string' && t.dateStr.startsWith(monthPrefix)
  );
  if (alreadyApplied) {
    return null;
  }

  const maxDay = getDaysCountInMonth(safeYm);
  const clampedDay = Math.min(maxDay, Math.max(1, item.dayOfMonth || 1));
  const dateStr = `${safeYm}-${String(clampedDay).padStart(2, '0')}`;

  return addTransaction({
    type: item.type,
    amount: item.amount,
    categoryId: item.categoryId,
    dateStr,
    note: item.title,
    paymentMethod: 'transfer',
    recurringId: item.id,
  });
}

export function addSavingsGoal(goal) {
  if (!goal || typeof goal !== 'object') return null;
  const normalized = normalizeSavingsGoal({
    ...goal,
    id: typeof goal.id === 'string' && goal.id.trim() ? goal.id.trim() : generateId('goal'),
    createdAt: Date.now(),
  });
  if (!normalized) return null;
  state.savingsGoals.push(normalized);
  commit();
  return normalized;
}

export function updateSavingsGoal(id, partial) {
  if (!id || !partial || typeof partial !== 'object') return null;
  const idx = state.savingsGoals.findIndex((g) => g.id === id);
  if (idx === -1) return null;
  const current = state.savingsGoals[idx];
  const updated = normalizeSavingsGoal({
    ...current,
    ...partial,
    id: current.id,
    createdAt: current.createdAt,
  });
  if (!updated) return null;
  state.savingsGoals[idx] = updated;
  commit();
  return updated;
}

export function contributeSavingsGoal(id, delta) {
  const idx = state.savingsGoals.findIndex((g) => g.id === id);
  if (idx === -1) return null;
  const safeDelta = toFiniteNumber(delta, 0);
  const current = state.savingsGoals[idx];
  const nextAmount = Math.max(0, current.currentAmount + safeDelta);
  state.savingsGoals[idx] = {
    ...current,
    currentAmount: nextAmount,
  };
  commit();
  return state.savingsGoals[idx];
}

export function deleteSavingsGoal(id) {
  const idx = state.savingsGoals.findIndex((g) => g.id === id);
  if (idx === -1) return false;
  state.savingsGoals.splice(idx, 1);
  commit();
  return true;
}

// ============================================================================
// BÜTÇE PLANI
// ============================================================================

export function updatePlan(partial) {
  if (!partial || typeof partial !== 'object') return state.plan;
  state.plan = normalizePlan({ ...state.plan, ...partial });
  commit();
  return state.plan;
}

export function updatePlanItem(id, partial) {
  const items = state.plan.items.map((it) => (it.id === id ? { ...it, ...partial, id } : it));
  return updatePlan({ items });
}

export function addPlanItem(item = {}) {
  const id = generateId('p');
  updatePlan({ items: [...state.plan.items, {
    id,
    name: item.name || 'Yeni kalem',
    group: item.group || 'want',
    amount: item.amount || 0,
    categoryIds: item.categoryIds || [],
    weekly: Boolean(item.weekly),
  }] });
  return id;
}

export function deletePlanItem(id) {
  return updatePlan({ items: state.plan.items.filter((it) => it.id !== id) });
}

export function resetAllData() {
  state = createDefaultState();
  commit();
  return state;
}

// ============================================================================
// COMPUTED SELECTORS (EXPORTED)
// ============================================================================

/** Plan kaleminin bu ayki gerçek harcaması: bağlı kategorilerin toplamı. */
export function getPlanItemActual(item, spentByCategory) {
  return (item?.categoryIds || []).reduce((sum, c) => sum + (spentByCategory.get(c) || 0), 0);
}

export function getMonthFinanceSummary(ym = selectedMonth, targetState = state) {
  const safeYm = isValidMonthStr(ym) ? ym : getCurrentMonthStr();
  const monthPrefix = `${safeYm}-`;
  const monthDays = getMonthDays(safeYm);
  const currentYm = getCurrentMonthStr();
  const isCurrentMonth = safeYm === currentYm;
  const remainingDays = isCurrentMonth ? Math.max(1, monthDays.length - new Date().getDate() + 1) : 0;

  const fixedIncome = toNonNegativeNumber(targetState?.profile?.monthlyFixedIncome, 0);
  const transactions = Array.isArray(targetState?.transactions) ? targetState.transactions : [];
  const categories = Array.isArray(targetState?.categories) ? targetState.categories : DEFAULT_CATEGORIES;
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const planItems = Array.isArray(targetState?.plan?.items) ? targetState.plan.items : [];
  const planTotal = planItems.reduce((sum, it) => sum + toNonNegativeNumber(it.amount, 0), 0);

  let extraIncome = 0;
  let totalExpense = 0;
  const dayTotals = new Map();
  for (let i = 0; i < monthDays.length; i++) {
    dayTotals.set(monthDays[i], { day: i + 1, dateStr: monthDays[i], expense: 0, income: 0 });
  }
  const catTotals = new Map();

  for (const tx of transactions) {
    if (!tx || typeof tx.dateStr !== 'string' || !tx.dateStr.startsWith(monthPrefix)) continue;
    const amt = toNonNegativeNumber(tx.amount, 0);
    const dayBucket = dayTotals.get(tx.dateStr);
    if (tx.type === 'income') {
      extraIncome += amt;
      if (dayBucket) dayBucket.income += amt;
    } else {
      totalExpense += amt;
      if (dayBucket) dayBucket.expense += amt;
      const catId = tx.categoryId || 'diger_gider';
      const existing = catTotals.get(catId) || { total: 0, count: 0 };
      existing.total += amt;
      existing.count += 1;
      catTotals.set(catId, existing);
    }
  }

  const totalIncome = fixedIncome + extraIncome;
  const netBalance = totalIncome - totalExpense;
  const savingsRate = totalIncome > 0 ? Math.round((netBalance / totalIncome) * 100) : 0;

  // Günlük harcama hakkı yalnızca içinde bulunulan ay için anlamlı.
  // Plan varsa plan kalanı, yoksa net bakiye kalan günlere bölünür.
  const spendRoom = planTotal > 0 ? planTotal - totalExpense : netBalance;
  const dailySafeSpend = isCurrentMonth ? Math.max(0, spendRoom / remainingDays) : 0;

  const categoryBreakdown = [];
  for (const [catId, agg] of catTotals.entries()) {
    const meta = categoryMap.get(catId) || { name: 'Diğer Gider', color: '#64748B', icon: 'tag' };
    categoryBreakdown.push({
      categoryId: catId,
      name: meta.name,
      color: meta.color,
      icon: meta.icon,
      total: agg.total,
      count: agg.count,
      pct: totalExpense > 0 ? Math.round((agg.total / totalExpense) * 100) : 0,
    });
  }
  categoryBreakdown.sort((a, b) => b.total - a.total);

  const spentByCategory = new Map([...catTotals.entries()].map(([k, v]) => [k, v.total]));
  const planStatus = planItems
    .filter((it) => it.amount > 0 && it.categoryIds.length > 0)
    .map((it) => {
      const actual = getPlanItemActual(it, spentByCategory);
      return { id: it.id, name: it.name, limit: it.amount, actual, pct: Math.round((actual / it.amount) * 100) };
    })
    .sort((a, b) => b.pct - a.pct);

  const prevPrefix = `${getPrevMonthStr(safeYm)}-`;
  let prevMonthExpense = 0;
  for (const tx of transactions) {
    if (tx && tx.type === 'expense' && typeof tx.dateStr === 'string' && tx.dateStr.startsWith(prevPrefix)) {
      prevMonthExpense += toNonNegativeNumber(tx.amount, 0);
    }
  }
  const momChangePct = prevMonthExpense > 0
    ? Math.round(((totalExpense - prevMonthExpense) / prevMonthExpense) * 100)
    : null;

  const insights = [];
  if (planTotal > 0 && totalExpense > planTotal) {
    insights.push({
      tone: 'danger',
      title: 'Bütçe aşıldı',
      detail: `${formatCurrencyInline(planTotal)} planın ${formatCurrencyInline(totalExpense - planTotal)} üzerindesin.`,
    });
  } else if (planTotal > 0 && totalExpense >= planTotal * 0.8) {
    insights.push({
      tone: 'warn',
      title: `Bütçenin %${Math.round((totalExpense / planTotal) * 100)}'i kullanıldı`,
      detail: `Planda ${formatCurrencyInline(planTotal - totalExpense)} kaldı.`,
    });
  } else if (totalIncome > 0 && netBalance < 0) {
    insights.push({
      tone: 'danger',
      title: 'Gider geliri aştı',
      detail: `Bu ay ${formatCurrencyInline(-netBalance)} açıktasın.`,
    });
  } else if (isCurrentMonth && spendRoom > 0) {
    insights.push({
      tone: 'good',
      title: `Günde ${formatCurrencyInline(dailySafeSpend)} harcayabilirsin`,
      detail: `Kalan ${remainingDays} gün için ${planTotal > 0 ? 'plandaki' : 'gelirden kalan'} pay.`,
    });
  } else if (fixedIncome <= 0) {
    insights.push({
      tone: 'info',
      title: 'Gelirini gir',
      detail: 'Bütçe sayfasında aylık gelirini ve harcama kalemlerini gir, takip otomatik başlar.',
    });
  }

  const overItem = planStatus.find((p) => p.actual > p.limit);
  const nearItem = !overItem ? planStatus.find((p) => p.pct >= 80) : null;
  if (overItem) {
    insights.push({
      tone: 'danger',
      title: `${overItem.name} aşıldı`,
      detail: `${formatCurrencyInline(overItem.limit)} plana karşı ${formatCurrencyInline(overItem.actual)} harcandı.`,
    });
  } else if (nearItem) {
    insights.push({
      tone: 'warn',
      title: `${nearItem.name} sınıra yakın`,
      detail: `Planın %${nearItem.pct}'i harcandı (${formatCurrencyInline(nearItem.actual)}).`,
    });
  } else if (categoryBreakdown.length > 0) {
    const top = categoryBreakdown[0];
    insights.push({
      tone: 'info',
      title: `En büyük gider: ${top.name}`,
      detail: `Harcamanın %${top.pct}'i (${formatCurrencyInline(top.total)}).`,
    });
  }

  if (momChangePct !== null && momChangePct > 10) {
    insights.push({
      tone: 'warn',
      title: `Geçen aya göre %${momChangePct} fazla`,
      detail: `Geçen ay ${formatCurrencyInline(prevMonthExpense)}, bu ay ${formatCurrencyInline(totalExpense)}.`,
    });
  } else if (momChangePct !== null && momChangePct < -5) {
    insights.push({
      tone: 'good',
      title: `Geçen aya göre %${Math.abs(momChangePct)} az`,
      detail: `Geçen aydan ${formatCurrencyInline(prevMonthExpense - totalExpense)} daha az harcadın.`,
    });
  }

  return {
    ym: safeYm,
    isCurrentMonth,
    remainingDays,
    fixedIncome,
    extraIncome,
    totalIncome,
    totalExpense,
    netBalance,
    savingsRate,
    dailySafeSpend,
    categoryBreakdown,
    dailyExpenses: Array.from(dayTotals.values()),
    prevMonthExpense,
    momChangePct,
    planTotal,
    planStatus,
    planPct: planTotal > 0 ? Math.round((totalExpense / planTotal) * 100) : 0,
    insights: insights.slice(0, 3),
  };
}
