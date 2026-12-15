(() => {
  'use strict';

  const HISTORY_KEY = 'lkr_price_calc_history_v1';
  const DRAFT_KEY = 'lkr_price_calc_draft_v1';
  const THEME_KEY = 'lkr_price_calc_theme_v1';

  const numberFormatter = new Intl.NumberFormat('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatLKR(value) {
    const num = Number.isFinite(value) ? value : 0;
    const sign = num < 0 ? '- ' : '';
    return `${sign}LKR ${numberFormatter.format(Math.abs(num))}`;
  }

  function toNum(val) {
    const n = parseFloat(val);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function applyRounding(amount, rule) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    switch (rule) {
      case 'nearest-1': return Math.round(amount);
      case 'nearest-5': return Math.round(amount / 5) * 5;
      case 'nearest-10': return Math.round(amount / 10) * 10;
      case 'nearest-50': return Math.round(amount / 50) * 50;
      case 'nearest-100': return Math.round(amount / 100) * 100;
      case 'ceil-10': return Math.ceil(amount / 10) * 10;
      case 'ceil-50': return Math.ceil(amount / 50) * 50;
      case 'ceil-100': return Math.ceil(amount / 100) * 100;
      default: return Math.round(amount * 100) / 100;
    }
  }

  function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeCostItems(obj) {
    if (Array.isArray(obj.costItems) && obj.costItems.length > 0) {
      return obj.costItems.map((item, idx) => ({
        id: item.id || uid(),
        name: typeof item.name === 'string' ? item.name : `Item ${idx + 1}`,
        amount: item.amount ?? '',
        scope: item.scope === 'batch' ? 'batch' : 'unit'
      }));
    }
    return [
      { id: uid(), name: 'Item 1', amount: obj.itemCost ?? '', scope: 'unit' }
    ];
  }

  function defaultState() {
    return {
      itemName: '',
      category: '',
      quantity: 1,
      costItems: [
        { id: uid(), name: 'Item 1', amount: '', scope: 'unit' }
      ],
      packageCost: '',
      packageScope: 'unit',
      deliveryCost: '',
      deliveryScope: 'batch',
      expenses: [
        { id: uid(), name: 'Transport', amount: '', scope: 'batch' }
      ],
      profitMode: 'markup',
      profitValue: 25,
      taxPct: '',
      discountPct: '',
      roundingRule: 'exact'
    };
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return {
        ...defaultState(),
        ...parsed,
        costItems: normalizeCostItems(parsed),
        expenses: Array.isArray(parsed.expenses)
          ? parsed.expenses.map((e) => ({
              id: e.id || uid(),
              name: typeof e.name === 'string' ? e.name : '',
              amount: e.amount ?? '',
              scope: e.scope === 'unit' ? 'unit' : 'batch'
            }))
          : defaultState().expenses
      };
    } catch {
      return defaultState();
    }
  }

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      showToast('Could not save to device storage.');
    }
  }

  // Pure calculation engine
  function calculatePricing(s) {
    const qty = Math.max(1, Math.floor(toNum(s.quantity)) || 1);
    const rawCostItems = Array.isArray(s.costItems) && s.costItems.length > 0
      ? s.costItems
      : [{ id: 'legacy', name: 'Item 1', amount: s.itemCost ?? 0, scope: 'unit' }];

    const costItemDetails = rawCostItems.map((item, idx) => {
      const raw = toNum(item.amount);
      const unitAmount = item.scope === 'batch' ? raw / qty : raw;
      return {
        id: item.id,
        name: (item.name || '').trim() || `Item ${idx + 1}`,
        rawAmount: raw,
        scope: item.scope === 'batch' ? 'batch' : 'unit',
        unitAmount
      };
    });

    const unitItemCost = costItemDetails.reduce((sum, item) => sum + item.unitAmount, 0);
    const rawPack = toNum(s.packageCost);
    const unitPackageCost = s.packageScope === 'batch' ? rawPack / qty : rawPack;

    const rawDelivery = toNum(s.deliveryCost);
    const unitDeliveryCost = s.deliveryScope === 'batch' ? rawDelivery / qty : rawDelivery;

    const expenseItems = (s.expenses || []).map((exp) => {
      const raw = toNum(exp.amount);
      const unitAmount = exp.scope === 'batch' ? raw / qty : raw;
      return {
        id: exp.id,
        name: exp.name.trim() || 'Other expense',
        rawAmount: raw,
        scope: exp.scope,
        unitAmount
      };
    });

    const unitOtherCost = expenseItems.reduce((sum, e) => sum + e.unitAmount, 0);
    const totalUnitCost = unitItemCost + unitPackageCost + unitDeliveryCost + unitOtherCost;

    const profitInput = toNum(s.profitValue);
    let targetProfit = 0;
    let marginError = '';

    if (s.profitMode === 'markup') {
      targetProfit = totalUnitCost * (profitInput / 100);
    } else if (s.profitMode === 'margin') {
      if (profitInput >= 100) {
        marginError = 'Profit margin must be less than 100%.';
        targetProfit = 0;
      } else {
        const base = totalUnitCost / (1 - profitInput / 100);
        targetProfit = base - totalUnitCost;
      }
    } else {
      targetProfit = profitInput;
    }

    const basePriceBeforeTax = totalUnitCost + targetProfit;
    const taxPct = Math.min(100, toNum(s.taxPct));
    const discountPct = Math.min(99.9, toNum(s.discountPct));

    const preRoundTax = basePriceBeforeTax * (taxPct / 100);
    const preRoundFinalPrice = basePriceBeforeTax + preRoundTax;
    const finalSellingPrice = applyRounding(preRoundFinalPrice, s.roundingRule);

    // Back-calculate tax & profit from rounded selling price so breakdown sums accurately
    const taxAmount = taxPct > 0 ? finalSellingPrice - finalSellingPrice / (1 + taxPct / 100) : 0;
    const exTaxSellingPrice = finalSellingPrice - taxAmount;
    const profitBeforeDiscount = exTaxSellingPrice - totalUnitCost;

    const discountAmount = discountPct > 0 ? finalSellingPrice * (discountPct / 100) : 0;
    const priceAfterDiscount = finalSellingPrice - discountAmount;
    const taxAfterDiscount = taxPct > 0 ? priceAfterDiscount - priceAfterDiscount / (1 + taxPct / 100) : 0;
    const exTaxAfterDiscount = priceAfterDiscount - taxAfterDiscount;
    const actualProfit = discountPct > 0 ? exTaxAfterDiscount - totalUnitCost : profitBeforeDiscount;
    const effectiveRevenueExTax = discountPct > 0 ? exTaxAfterDiscount : exTaxSellingPrice;

    const actualMarkupPct = totalUnitCost > 0 ? (actualProfit / totalUnitCost) * 100 : 0;
    const actualMarginPct = effectiveRevenueExTax > 0 ? (actualProfit / effectiveRevenueExTax) * 100 : 0;

    return {
      qty,
      unitItemCost,
      costItemDetails,
      unitPackageCost,
      unitDeliveryCost,
      unitOtherCost,
      expenseItems,
      totalUnitCost,
      taxPct,
      discountPct,
      taxAmount: discountPct > 0 ? taxAfterDiscount : taxAmount,
      discountAmount,
      finalSellingPrice,
      priceAfterDiscount,
      actualProfit,
      actualMarkupPct,
      actualMarginPct,
      marginError,
      batchCost: totalUnitCost * qty,
      batchRevenue: (discountPct > 0 ? priceAfterDiscount : finalSellingPrice) * qty,
      batchProfit: actualProfit * qty
    };
  }

  // State
  let state = loadDraft();
  let history = loadHistory();
  let deferredInstallPrompt = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    itemName: $('itemName'),
    category: $('category'),
    quantity: $('quantity'),
    qtyMinus: $('qtyMinus'),
    qtyPlus: $('qtyPlus'),
    qtyHint: $('qtyHint'),
    qtyHintNum: $('qtyHintNum'),
    costItemsList: $('costItemsList'),
    addCostItemBtn: $('addCostItemBtn'),
    costItemsTotalRow: $('costItemsTotalRow'),
    costItemsSubtotal: $('costItemsSubtotal'),
    packageCost: $('packageCost'),
    deliveryCost: $('deliveryCost'),
    expensesList: $('expensesList'),
    addExpenseBtn: $('addExpenseBtn'),
    profitLabel: $('profitLabel'),
    profitPrefix: $('profitPrefix'),
    profitSuffix: $('profitSuffix'),
    profitValue: $('profitValue'),
    profitHint: $('profitHint'),
    profitWarning: $('profitWarning'),
    profitPresets: $('profitPresets'),
    taxPct: $('taxPct'),
    discountPct: $('discountPct'),
    roundingRule: $('roundingRule'),
    summaryItemLabel: $('summaryItemLabel'),
    finalSellingPrice: $('finalSellingPrice'),
    mobileFinalPrice: $('mobileFinalPrice'),
    heroProfit: $('heroProfit'),
    heroMargin: $('heroMargin'),
    segItem: $('segItem'),
    segPack: $('segPack'),
    segDeliv: $('segDeliv'),
    segOther: $('segOther'),
    segTax: $('segTax'),
    segProfit: $('segProfit'),
    outItemCost: $('outItemCost'),
    outPackageCost: $('outPackageCost'),
    outDeliveryCost: $('outDeliveryCost'),
    outOtherCost: $('outOtherCost'),
    outTotalCost: $('outTotalCost'),
    outProfit: $('outProfit'),
    rowTax: $('rowTax'),
    outTax: $('outTax'),
    rowDiscount: $('rowDiscount'),
    outDiscount: $('outDiscount'),
    rowAfterDiscount: $('rowAfterDiscount'),
    outAfterDiscount: $('outAfterDiscount'),
    outMarkupPct: $('outMarkupPct'),
    outMarginPct: $('outMarginPct'),
    metricBatchCostWrap: $('metricBatchCostWrap'),
    metricBatchRevenueWrap: $('metricBatchRevenueWrap'),
    metricBatchProfitWrap: $('metricBatchProfitWrap'),
    outBatchCost: $('outBatchCost'),
    outBatchRevenue: $('outBatchRevenue'),
    outBatchProfit: $('outBatchProfit'),
    outBatchQty: $('outBatchQty'),
    lossWarning: $('lossWarning'),
    lossAmount: $('lossAmount'),
    saveBtn: $('saveBtn'),
    mobileSaveBtn: $('mobileSaveBtn'),
    copyBtn: $('copyBtn'),
    shareBtn: $('shareBtn'),
    resetBtn: $('resetBtn'),
    savedCount: $('savedCount'),
    mobileSavedCount: $('mobileSavedCount'),
    historyList: $('historyList'),
    historyEmpty: $('historyEmpty'),
    searchHistory: $('searchHistory'),
    exportCsvBtn: $('exportCsvBtn'),
    clearHistoryBtn: $('clearHistoryBtn'),
    goToCalcBtn: $('goToCalcBtn'),
    calculatorView: $('calculatorView'),
    historyView: $('historyView'),
    mobileStickyBar: $('mobileStickyBar'),
    themeToggle: $('themeToggle'),
    installBtn: $('installBtn'),
    offlinePill: $('offlinePill'),
    toast: $('toast')
  };

  let toastTimer = null;
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
    }, 2400);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    }
  }

  function syncScopeButtons(container, value) {
    container.querySelectorAll('.scope-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.value === value);
    });
  }

  function renderProfitModeUI() {
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      const isActive = tab.dataset.mode === state.profitMode;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });

    if (state.profitMode === 'markup') {
      els.profitLabel.textContent = 'Profit Markup (% on total cost)';
      els.profitPrefix.hidden = true;
      els.profitSuffix.hidden = false;
      els.profitSuffix.textContent = '%';
      els.profitHint.textContent = 'Adds a percentage on top of your total cost per unit.';
      renderProfitPresets([10, 15, 20, 25, 30, 40, 50], '%');
    } else if (state.profitMode === 'margin') {
      els.profitLabel.textContent = 'Target Profit Margin (% of selling price)';
      els.profitPrefix.hidden = true;
      els.profitSuffix.hidden = false;
      els.profitSuffix.textContent = '%';
      els.profitHint.textContent = 'Percentage of the final selling price that stays as profit.';
      renderProfitPresets([10, 15, 20, 25, 30, 40, 50], '%');
    } else {
      els.profitLabel.textContent = 'Fixed Profit Amount (per unit)';
      els.profitPrefix.hidden = false;
      els.profitSuffix.hidden = true;
      els.profitHint.textContent = 'Adds a fixed LKR profit amount per unit on top of total cost.';
      renderProfitPresets([100, 250, 500, 750, 1000, 1500, 2000], ' LKR');
    }
  }

  function renderProfitPresets(values, suffix) {
    els.profitPresets.innerHTML = '';
    values.forEach((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = suffix === '%' ? `${val}%` : `LKR ${val.toLocaleString('en-LK')}`;
      btn.addEventListener('click', () => {
        state.profitValue = val;
        els.profitValue.value = val;
        updateCalculation();
      });
      els.profitPresets.appendChild(btn);
    });
  }

  function renderExpenses() {
    els.expensesList.innerHTML = '';
    state.expenses.forEach((exp) => {
      const row = document.createElement('div');
      row.className = 'expense-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.placeholder = 'Expense name (e.g. Transport)';
      nameInput.value = exp.name;
      nameInput.setAttribute('aria-label', 'Expense name');
      nameInput.addEventListener('input', () => {
        exp.name = nameInput.value;
        updateCalculation();
      });

      const moneyWrap = document.createElement('div');
      moneyWrap.className = 'money-input';

      const prefix = document.createElement('span');
      prefix.className = 'currency-prefix';
      prefix.textContent = 'LKR';

      const amountInput = document.createElement('input');
      amountInput.type = 'number';
      amountInput.min = '0';
      amountInput.step = 'any';
      amountInput.placeholder = '0.00';
      amountInput.inputMode = 'decimal';
      amountInput.value = exp.amount;
      amountInput.setAttribute('aria-label', `${exp.name || 'Expense'} amount in LKR`);
      amountInput.addEventListener('input', () => {
        exp.amount = amountInput.value;
        updateCalculation();
      });

      moneyWrap.append(prefix, amountInput);

      const scopeToggle = document.createElement('div');
      scopeToggle.className = 'scope-toggle';
      scopeToggle.setAttribute('role', 'group');

      ['batch', 'unit'].forEach((val) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `scope-btn${exp.scope === val ? ' active' : ''}`;
        btn.textContent = val === 'batch' ? 'Total' : 'Unit';
        btn.addEventListener('click', () => {
          exp.scope = val;
          syncScopeButtons(scopeToggle, val);
          updateCalculation();
        });
        scopeToggle.appendChild(btn);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove-btn';
      removeBtn.title = 'Remove expense';
      removeBtn.setAttribute('aria-label', `Remove ${exp.name || 'expense'}`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        state.expenses = state.expenses.filter((item) => item.id !== exp.id);
        renderExpenses();
        updateCalculation();
      });

      row.append(nameInput, moneyWrap, scopeToggle, removeBtn);
      els.expensesList.appendChild(row);
    });
  }

  function renderCostItems() {
    els.costItemsList.innerHTML = '';
    const canRemove = state.costItems.length > 1;
    state.costItems.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'expense-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.placeholder = `Item ${idx + 1} name (optional)`;
      nameInput.value = item.name;
      nameInput.setAttribute('aria-label', `Item ${idx + 1} name`);
      nameInput.addEventListener('input', () => {
        item.name = nameInput.value;
        updateCalculation();
      });

      const moneyWrap = document.createElement('div');
      moneyWrap.className = 'money-input';

      const prefix = document.createElement('span');
      prefix.className = 'currency-prefix';
      prefix.textContent = 'LKR';

      const amountInput = document.createElement('input');
      amountInput.type = 'number';
      amountInput.min = '0';
      amountInput.step = 'any';
      amountInput.placeholder = '0.00';
      amountInput.inputMode = 'decimal';
      amountInput.value = item.amount;
      amountInput.setAttribute('aria-label', `${item.name || `Item ${idx + 1}`} cost in LKR`);
      amountInput.addEventListener('input', () => {
        item.amount = amountInput.value;
        updateCalculation();
      });

      moneyWrap.append(prefix, amountInput);

      const scopeToggle = document.createElement('div');
      scopeToggle.className = 'scope-toggle';
      scopeToggle.setAttribute('role', 'group');

      ['unit', 'batch'].forEach((val) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `scope-btn${item.scope === val ? ' active' : ''}`;
        btn.textContent = val === 'unit' ? 'Unit' : 'Total';
        btn.addEventListener('click', () => {
          item.scope = val;
          syncScopeButtons(scopeToggle, val);
          updateCalculation();
        });
        scopeToggle.appendChild(btn);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove-btn';
      removeBtn.title = 'Remove item';
      removeBtn.setAttribute('aria-label', `Remove ${item.name || `Item ${idx + 1}`}`);
      removeBtn.textContent = '×';
      removeBtn.disabled = !canRemove;
      removeBtn.style.visibility = canRemove ? 'visible' : 'hidden';
      removeBtn.addEventListener('click', () => {
        if (state.costItems.length <= 1) return;
        state.costItems = state.costItems.filter((x) => x.id !== item.id);
        renderCostItems();
        updateCalculation();
      });

      row.append(nameInput, moneyWrap, scopeToggle, removeBtn);
      els.costItemsList.appendChild(row);
    });
  }

  function populateFormFromState() {
    els.itemName.value = state.itemName;
    els.category.value = state.category;
    els.quantity.value = state.quantity;
    els.packageCost.value = state.packageCost;
    els.deliveryCost.value = state.deliveryCost;
    els.profitValue.value = state.profitValue;
    els.taxPct.value = state.taxPct;
    els.discountPct.value = state.discountPct;
    els.roundingRule.value = state.roundingRule;

    document.querySelectorAll('.scope-toggle[data-target="packageScope"]').forEach((c) => {
      syncScopeButtons(c, state.packageScope);
    });
    document.querySelectorAll('.scope-toggle[data-target="deliveryScope"]').forEach((c) => {
      syncScopeButtons(c, state.deliveryScope);
    });

    renderProfitModeUI();
    renderCostItems();
    renderExpenses();
    updateCalculation();
  }

  function updateCalculation() {
    saveDraft();
    const res = calculatePricing(state);

    els.qtyHint.hidden = res.qty <= 1;
    els.qtyHintNum.textContent = String(res.qty);

    els.profitWarning.hidden = !res.marginError;
    els.profitWarning.textContent = res.marginError;

    els.summaryItemLabel.textContent = state.itemName.trim() || 'Untitled Item';
    const nextFinalText = formatLKR(res.finalSellingPrice);
    if (els.finalSellingPrice.textContent !== nextFinalText) {
      els.finalSellingPrice.textContent = nextFinalText;
      els.finalSellingPrice.classList.remove('pop');
      void els.finalSellingPrice.offsetWidth;
      els.finalSellingPrice.classList.add('pop');
    }
    els.mobileFinalPrice.textContent = formatLKR(
      res.discountPct > 0 ? res.priceAfterDiscount : res.finalSellingPrice
    );
    els.heroProfit.textContent = formatLKR(res.actualProfit);
    els.heroMargin.textContent = `${res.actualMarginPct.toFixed(1)}%`;

    els.costItemsTotalRow.hidden = res.costItemDetails.length <= 1;
    els.costItemsSubtotal.textContent = formatLKR(res.unitItemCost);

    els.outItemCost.textContent = formatLKR(res.unitItemCost);
    els.outPackageCost.textContent = formatLKR(res.unitPackageCost);
    els.outDeliveryCost.textContent = formatLKR(res.unitDeliveryCost);
    els.outOtherCost.textContent = formatLKR(res.unitOtherCost);
    els.outTotalCost.textContent = formatLKR(res.totalUnitCost);
    els.outProfit.textContent = formatLKR(res.actualProfit);

    els.rowTax.hidden = res.taxPct <= 0;
    els.outTax.textContent = formatLKR(res.taxAmount);

    els.rowDiscount.hidden = res.discountPct <= 0;
    els.rowAfterDiscount.hidden = res.discountPct <= 0;
    els.outDiscount.textContent = `- ${formatLKR(res.discountAmount)}`;
    els.outAfterDiscount.textContent = formatLKR(res.priceAfterDiscount);

    els.outMarkupPct.textContent = `${res.actualMarkupPct.toFixed(1)}%`;
    els.outMarginPct.textContent = `${res.actualMarginPct.toFixed(1)}%`;

    const showBatch = res.qty > 1;
    els.metricBatchCostWrap.hidden = !showBatch;
    els.metricBatchRevenueWrap.hidden = !showBatch;
    els.metricBatchProfitWrap.hidden = !showBatch;
    els.outBatchQty.textContent = String(res.qty);
    els.outBatchCost.textContent = formatLKR(res.batchCost);
    els.outBatchRevenue.textContent = formatLKR(res.batchRevenue);
    els.outBatchProfit.textContent = formatLKR(res.batchProfit);

    const isLoss = res.totalUnitCost > 0 && res.actualProfit < -0.005;
    els.lossWarning.hidden = !isLoss;
    els.lossAmount.textContent = formatLKR(Math.abs(res.actualProfit));

    // Stacked breakdown bar percentages
    const positiveProfit = Math.max(0, res.actualProfit);
    const barTotal =
      res.unitItemCost +
      res.unitPackageCost +
      res.unitDeliveryCost +
      res.unitOtherCost +
      res.taxAmount +
      positiveProfit;

    const pct = (v) => (barTotal > 0 ? `${(v / barTotal) * 100}%` : '0%');
    els.segItem.style.width = pct(res.unitItemCost);
    els.segPack.style.width = pct(res.unitPackageCost);
    els.segDeliv.style.width = pct(res.unitDeliveryCost);
    els.segOther.style.width = pct(res.unitOtherCost);
    els.segTax.style.width = pct(res.taxAmount);
    els.segProfit.style.width = pct(positiveProfit);
  }

  function buildSummaryText() {
    const res = calculatePricing(state);
    const activeCostItems = res.costItemDetails.filter((i) => i.unitAmount > 0);
    const costLines = activeCostItems.length > 1
      ? [
          ...activeCostItems.map((i) => `- ${i.name}: ${formatLKR(i.unitAmount)}`),
          `Item cost total: ${formatLKR(res.unitItemCost)}`
        ]
      : [`Item cost: ${formatLKR(res.unitItemCost)}`];

    const lines = [
      `Price Calculation - ${state.itemName.trim() || 'Untitled Item'}`,
      state.category.trim() ? `Category: ${state.category.trim()}` : null,
      res.qty > 1 ? `Quantity: ${res.qty} units` : null,
      '------------------------',
      ...costLines,
      `Package cost: ${formatLKR(res.unitPackageCost)}`,
      `Delivery charges: ${formatLKR(res.unitDeliveryCost)}`,
      ...res.expenseItems
        .filter((e) => e.unitAmount > 0)
        .map((e) => `${e.name}: ${formatLKR(e.unitAmount)}`),
      `Total cost per unit: ${formatLKR(res.totalUnitCost)}`,
      res.taxPct > 0 ? `Tax/VAT (${res.taxPct}%): ${formatLKR(res.taxAmount)}` : null,
      `Profit per unit: ${formatLKR(res.actualProfit)} (${res.actualMarginPct.toFixed(1)}% margin)`,
      '------------------------',
      `Final Selling Price: ${formatLKR(res.finalSellingPrice)}`,
      res.discountPct > 0
        ? `After ${res.discountPct}% discount: ${formatLKR(res.priceAfterDiscount)}`
        : null,
      res.qty > 1 ? `Total Batch Profit (${res.qty} units): ${formatLKR(res.batchProfit)}` : null
    ];
    return lines.filter(Boolean).join('\n');
  }

  function spawnSparkles(targetEl) {
    if (!targetEl || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      return;
    }
    const rect = targetEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const glyphs = ['✨', '💖', '🌸', '✦', '⭐'];
    const colors = ['#ec4899', '#a855f7', '#fb923c', '#f472b6', '#34d399'];

    for (let i = 0; i < 12; i++) {
      const el = document.createElement('span');
      el.className = 'sparkle-particle';
      el.textContent = glyphs[i % glyphs.length];
      el.style.color = colors[i % colors.length];
      el.style.left = `${cx}px`;
      el.style.top = `${cy}px`;
      const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.4;
      const dist = 42 + Math.random() * 58;
      el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      el.style.setProperty('--dy', `${Math.sin(angle) * dist - 22}px`);
      el.style.setProperty('--rot', `${(Math.random() - 0.5) * 160}deg`);
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 820);
    }
  }

  function saveCurrentCalculation(evt) {
    const res = calculatePricing(state);
    if (res.marginError) {
      showToast(res.marginError);
      return;
    }
    if (res.totalUnitCost <= 0 && res.finalSellingPrice <= 0) {
      showToast('Enter at least one cost before saving.');
      return;
    }
    const entry = {
      id: uid(),
      savedAt: new Date().toISOString(),
      snapshot: JSON.parse(JSON.stringify(state)),
      summary: {
        itemName: state.itemName.trim() || 'Untitled Item',
        category: state.category.trim(),
        qty: res.qty,
        totalUnitCost: res.totalUnitCost,
        finalSellingPrice: res.finalSellingPrice,
        priceAfterDiscount: res.discountPct > 0 ? res.priceAfterDiscount : res.finalSellingPrice,
        actualProfit: res.actualProfit,
        actualMarginPct: res.actualMarginPct,
        actualMarkupPct: res.actualMarkupPct,
        hasDiscount: res.discountPct > 0
      }
    };
    history.unshift(entry);
    saveHistory();
    renderHistory();
    spawnSparkles(evt && evt.currentTarget ? evt.currentTarget : els.saveBtn);
    showToast(`Saved "${entry.summary.itemName}" (${formatLKR(entry.summary.finalSellingPrice)}) ✨`);
  }

  function updateSavedCounts() {
    const count = String(history.length);
    els.savedCount.textContent = count;
    els.mobileSavedCount.textContent = count;
  }

  function renderHistory() {
    updateSavedCounts();
    const query = els.searchHistory.value.trim().toLowerCase();
    const filtered = history.filter((item) => {
      if (!query) return true;
      const name = (item.summary.itemName || '').toLowerCase();
      const cat = (item.summary.category || '').toLowerCase();
      return name.includes(query) || cat.includes(query);
    });

    els.historyList.innerHTML = '';
    els.historyEmpty.hidden = filtered.length > 0;
    els.historyList.hidden = filtered.length === 0;

    if (history.length > 0 && filtered.length === 0) {
      els.historyEmpty.hidden = false;
      els.historyEmpty.querySelector('h3').textContent = 'No matching items';
      els.historyEmpty.querySelector('p').textContent = `No saved calculations match "${els.searchHistory.value.trim()}".`;
      els.goToCalcBtn.hidden = true;
      return;
    }

    if (history.length === 0) {
      els.historyEmpty.querySelector('h3').textContent = 'No saved calculations yet';
      els.historyEmpty.querySelector('p').innerHTML =
        'Calculate an item\'s selling price and tap <strong>Save Calculation</strong> to keep it here for quick reference.';
      els.goToCalcBtn.hidden = false;
      return;
    }

    filtered.forEach((entry) => {
      const s = entry.summary;
      const card = document.createElement('article');
      card.className = 'history-card';

      const dateStr = new Date(entry.savedAt).toLocaleString('en-LK', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });

      const top = document.createElement('div');
      top.className = 'hc-top';

      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'hc-title';
      title.textContent = s.itemName;
      const meta = document.createElement('div');
      meta.className = 'hc-meta';
      meta.textContent = [s.category, s.qty > 1 ? `${s.qty} units` : '1 unit', dateStr]
        .filter(Boolean)
        .join(' • ');
      titleWrap.append(title, meta);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'remove-btn';
      delBtn.title = 'Delete calculation';
      delBtn.setAttribute('aria-label', `Delete ${s.itemName}`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        history = history.filter((item) => item.id !== entry.id);
        saveHistory();
        renderHistory();
        showToast('Removed saved item.');
      });

      top.append(titleWrap, delBtn);

      const price = document.createElement('div');
      price.className = 'hc-price';
      price.textContent = formatLKR(s.hasDiscount ? s.priceAfterDiscount : s.finalSellingPrice);

      const details = document.createElement('div');
      details.className = 'hc-details';
      details.innerHTML = `
        <div class="hc-detail"><span>Total Cost</span><strong>${formatLKR(s.totalUnitCost)}</strong></div>
        <div class="hc-detail"><span>Profit / Unit</span><strong>${formatLKR(s.actualProfit)}</strong></div>
        <div class="hc-detail"><span>Margin</span><strong>${Number(s.actualMarginPct).toFixed(1)}%</strong></div>
        <div class="hc-detail"><span>Markup</span><strong>${Number(s.actualMarkupPct).toFixed(1)}%</strong></div>
      `;

      const actions = document.createElement('div');
      actions.className = 'hc-actions';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'btn btn-primary';
      loadBtn.textContent = 'Load & Edit';
      loadBtn.addEventListener('click', () => {
        const snap = JSON.parse(JSON.stringify(entry.snapshot));
        state = {
          ...defaultState(),
          ...snap,
          costItems: normalizeCostItems(snap)
        };
        populateFormFromState();
        switchView('calculator');
        showToast(`Loaded "${s.itemName}"`);
      });

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-secondary';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        const text = `${s.itemName}\nTotal Cost: ${formatLKR(s.totalUnitCost)}\nSelling Price: ${formatLKR(s.finalSellingPrice)}\nProfit: ${formatLKR(s.actualProfit)} (${Number(s.actualMarginPct).toFixed(1)}% margin)`;
        await copyText(text, 'Copied item summary!');
      });

      actions.append(loadBtn, copyBtn);
      card.append(top, price, details, actions);
      els.historyList.appendChild(card);
    });
  }

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(successMsg);
    } catch {
      showToast('Could not copy text.');
    }
  }

  function exportHistoryCsv() {
    if (history.length === 0) {
      showToast('Nothing to export yet.');
      return;
    }
    const headers = [
      'Saved Date',
      'Item Name',
      'Category',
      'Quantity',
      'Item Cost (LKR)',
      'Package Cost / Unit (LKR)',
      'Delivery / Unit (LKR)',
      'Other Expenses / Unit (LKR)',
      'Total Cost / Unit (LKR)',
      'Profit / Unit (LKR)',
      'Markup %',
      'Margin %',
      'Final Selling Price (LKR)'
    ];
    const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = history.map((entry) => {
      const calc = calculatePricing(entry.snapshot);
      return [
        new Date(entry.savedAt).toISOString(),
        entry.summary.itemName,
        entry.summary.category,
        calc.qty,
        `LKR ${calc.unitItemCost.toFixed(2)}`,
        `LKR ${calc.unitPackageCost.toFixed(2)}`,
        `LKR ${calc.unitDeliveryCost.toFixed(2)}`,
        `LKR ${calc.unitOtherCost.toFixed(2)}`,
        `LKR ${calc.totalUnitCost.toFixed(2)}`,
        `LKR ${calc.actualProfit.toFixed(2)}`,
        `${calc.actualMarkupPct.toFixed(2)}%`,
        `${calc.actualMarginPct.toFixed(2)}%`,
        `LKR ${calc.finalSellingPrice.toFixed(2)}`
      ]
        .map(escape)
        .join(',');
    });
    const csv = [headers.map(escape).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `selling-prices-lkr-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported CSV with LKR prices!');
  }

  function switchView(viewName) {
    const isCalc = viewName === 'calculator';
    els.calculatorView.hidden = !isCalc;
    els.calculatorView.classList.toggle('active', isCalc);
    els.historyView.hidden = isCalc;
    els.historyView.classList.toggle('active', !isCalc);
    els.mobileStickyBar.classList.toggle('hidden-on-history', !isCalc);

    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bindEvents() {
    // View navigation
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    els.goToCalcBtn.addEventListener('click', () => switchView('calculator'));

    // Basic fields
    els.itemName.addEventListener('input', () => {
      state.itemName = els.itemName.value;
      updateCalculation();
    });
    els.category.addEventListener('input', () => {
      state.category = els.category.value;
      updateCalculation();
    });
    els.quantity.addEventListener('input', () => {
      state.quantity = els.quantity.value;
      updateCalculation();
    });
    els.qtyMinus.addEventListener('click', () => {
      const next = Math.max(1, (parseInt(els.quantity.value, 10) || 1) - 1);
      state.quantity = next;
      els.quantity.value = next;
      updateCalculation();
    });
    els.qtyPlus.addEventListener('click', () => {
      const next = (parseInt(els.quantity.value, 10) || 1) + 1;
      state.quantity = next;
      els.quantity.value = next;
      updateCalculation();
    });

    els.addCostItemBtn.addEventListener('click', () => {
      const nextNum = state.costItems.length + 1;
      state.costItems.push({ id: uid(), name: `Item ${nextNum}`, amount: '', scope: 'unit' });
      renderCostItems();
      updateCalculation();
      const nums = els.costItemsList.querySelectorAll('input[type="number"]');
      if (nums.length) nums[nums.length - 1].focus();
    });
    els.packageCost.addEventListener('input', () => {
      state.packageCost = els.packageCost.value;
      updateCalculation();
    });
    els.deliveryCost.addEventListener('input', () => {
      state.deliveryCost = els.deliveryCost.value;
      updateCalculation();
    });

    // Core scope toggles
    document.querySelectorAll('.scope-toggle[data-target]').forEach((group) => {
      const targetKey = group.dataset.target;
      group.querySelectorAll('.scope-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state[targetKey] = btn.dataset.value;
          syncScopeButtons(group, state[targetKey]);
          updateCalculation();
        });
      });
    });

    // Add expense & quick preset chips
    els.addExpenseBtn.addEventListener('click', () => {
      state.expenses.push({ id: uid(), name: '', amount: '', scope: 'batch' });
      renderExpenses();
      updateCalculation();
      const inputs = els.expensesList.querySelectorAll('input[type="text"]');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    document.querySelectorAll('.chip[data-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const presetName = chip.dataset.preset;
        state.expenses.push({ id: uid(), name: presetName, amount: '', scope: 'batch' });
        renderExpenses();
        updateCalculation();
        const nums = els.expensesList.querySelectorAll('input[type="number"]');
        if (nums.length) nums[nums.length - 1].focus();
      });
    });

    // Profit mode tabs
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.profitMode = tab.dataset.mode;
        if (state.profitMode === 'fixed' && state.profitValue <= 100) {
          state.profitValue = 500;
          els.profitValue.value = 500;
        } else if (state.profitMode !== 'fixed' && state.profitValue > 100) {
          state.profitValue = 25;
          els.profitValue.value = 25;
        }
        renderProfitModeUI();
        updateCalculation();
      });
    });

    els.profitValue.addEventListener('input', () => {
      state.profitValue = els.profitValue.value;
      updateCalculation();
    });

    els.taxPct.addEventListener('input', () => {
      state.taxPct = els.taxPct.value;
      updateCalculation();
    });
    els.discountPct.addEventListener('input', () => {
      state.discountPct = els.discountPct.value;
      updateCalculation();
    });
    els.roundingRule.addEventListener('change', () => {
      state.roundingRule = els.roundingRule.value;
      updateCalculation();
    });

    // Actions
    els.saveBtn.addEventListener('click', saveCurrentCalculation);
    els.mobileSaveBtn.addEventListener('click', saveCurrentCalculation);

    els.copyBtn.addEventListener('click', async () => {
      await copyText(buildSummaryText(), 'Summary copied (in LKR)!');
    });

    els.shareBtn.addEventListener('click', async () => {
      const text = buildSummaryText();
      if (navigator.share) {
        try {
          await navigator.share({
            title: `${state.itemName.trim() || 'Item'} Selling Price`,
            text
          });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      await copyText(text, 'Summary copied — ready to paste & share!');
    });

    els.resetBtn.addEventListener('click', () => {
      state = defaultState();
      populateFormFromState();
      showToast('Calculator cleared.');
    });

    // History actions
    els.searchHistory.addEventListener('input', renderHistory);
    els.exportCsvBtn.addEventListener('click', exportHistoryCsv);
    els.clearHistoryBtn.addEventListener('click', () => {
      if (history.length === 0) return;
      if (!confirm('Delete all saved price calculations from this device?')) return;
      history = [];
      saveHistory();
      renderHistory();
      showToast('All saved calculations cleared.');
    });

    // Theme
    els.themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // PWA install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      els.installBtn.hidden = false;
    });

    els.installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      els.installBtn.hidden = true;
    });

    window.addEventListener('appinstalled', () => {
      els.installBtn.hidden = true;
      showToast('App installed!');
    });
  }

  function updateOfflineBadge(swReady) {
    if (!els.offlinePill) return;
    if (!navigator.onLine) {
      els.offlinePill.hidden = false;
      els.offlinePill.textContent = '● Offline Mode';
      els.offlinePill.classList.add('is-offline');
    } else if (swReady || (navigator.serviceWorker && navigator.serviceWorker.controller)) {
      els.offlinePill.hidden = false;
      els.offlinePill.textContent = '● Offline Ready';
      els.offlinePill.classList.remove('is-offline');
    }
  }

  function registerServiceWorker() {
    window.addEventListener('online', () => updateOfflineBadge(true));
    window.addEventListener('offline', () => {
      updateOfflineBadge(true);
      showToast('Offline mode active — calculator still works!');
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').then((reg) => {
          updateOfflineBadge(true);
          if (reg.installing) {
            reg.installing.addEventListener('statechange', () => {
              if (reg.active) updateOfflineBadge(true);
            });
          }
        }).catch(() => {
          updateOfflineBadge(false);
        });
      });
    } else {
      updateOfflineBadge(false);
    }
  }

  // Initialize
  initTheme();
  bindEvents();
  populateFormFromState();
  renderHistory();
  registerServiceWorker();
})();
