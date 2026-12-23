/* =========================================================
   小蓝账本 · 交互脚本
   技术：原生 JavaScript（无任何框架）
   数据：全部保存在浏览器 localStorage 的 billList 中
   目录：
   01. 常量、图标与分类配置
   02. 全局状态与页面元素
   03. 通用工具函数
   04. localStorage 数据读写
   05. 页面渲染：分类、账单、统计
   06. ECharts 图表
   07. 记账页交互（含 AI 智能记账）
   08. 账单删除与撤销
   09. 页面切换、轻提示与初始化
   ========================================================= */

(() => {
  'use strict';

  // ==================== DeepSeek AI 配置（使用前请填写） ====================
  // 1. 前往 https://platform.deepseek.com/api_keys 创建 API Key
  // 2. 将你的 API Key 填在下面一对单引号之间（通常以 sk- 开头）
  // 3. 留空时点击“识别”会提示先完成配置，不影响原有手动记账功能
  // 注意：纯前端作业的 Key 会出现在浏览器请求中，请勿把填写了 Key 的代码上传到公开仓库。
  const DEEPSEEK_API_KEY = 'sk-3e99254abf6d4f11a1f1af696b9b5ac2';
  // DeepSeek 官方聊天接口（OpenAI 兼容格式）与模型名
  const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
  const DEEPSEEK_MODEL = 'deepseek-flash';
  // 请求超过 30 秒仍未完成时自动中止，避免加载状态一直不结束
  const AI_REQUEST_TIMEOUT = 30000;

  // 发给 DeepSeek 的系统提示词：限定字段、内置分类和 JSON 输出格式
  const AI_SYSTEM_PROMPT = [
    '你是一个中文智能记账助手，请把用户的一句话解析成一条账单。',
    '请严格只返回一个 JSON 对象，不要输出 Markdown 代码块、解释或任何多余文字。',
    'JSON 对象必须且只能包含 type、category、amount、remark 四个字段：',
    '1. type 只能是 "expense"（支出）或 "income"（收入）；无法判断时按 "expense" 处理。',
    '2. category 必须从对应类型的内置分类中选择：支出为 餐饮、交通、购物、娱乐、其他；收入为 生活费、兼职、红包、其他。',
    '3. amount 必须是大于 0 的数字，最多两位小数，不要带货币符号或单位。',
    '4. remark 是 30 个字以内的简短中文备注；无法判断时返回空字符串 ""。',
    '5. 不要编造用户没有表达的信息，分类选择最接近的一项。',
    '返回示例：{"type":"expense","category":"餐饮","amount":15,"remark":"午饭"}'
  ].join('\n');

  /* ---------- 01. 常量、图标与分类配置 ---------- */

  // 题目指定的 localStorage 键名，所有账单都以 JSON 数组的形式保存在这里
  const STORAGE_KEY = 'billList';

  const VALID_TABS = ['add', 'bills', 'stats'];
  const TYPE_LABELS = { expense: '支出', income: '收入' };
  const WEEKDAYS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const NOTE_MAX_LENGTH = 30;
  const MAX_AMOUNT = 9999999.99;

  // 主 CDN 在 index.html 中引入；若加载失败，再依次尝试以下备用地址
  const ECHARTS_FALLBACK_URLS = [
    'https://cdn.bootcdn.net/ajax/libs/echarts/5.5.1/echarts.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/echarts/5.5.1/echarts.min.js'
  ];

  // 金额格式化器：固定两位小数，自动添加千位分隔符
  const moneyFormatter = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  /**
   * 生成统一风格的内联 SVG 图标字符串。
   * 图标统一使用 currentColor，因此会跟随所属按钮或图标块的颜色。
   */
  function outlineIcon(paths) {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      paths +
      '</svg>'
    );
  }

  // 分类图标与少量提示图标（全部内联，不依赖外部图片或图标库）
  const ICONS = {
    // 支出分类图标
    food: outlineIcon(
      '<path d="M4 11h16a8 8 0 0 1-16 0Z"/><path d="M8 20h8"/>' +
      '<path d="M9 7.5c.7-1 .7-1.8 0-2.7M13 7.5c.7-1 .7-1.8 0-2.7M17 7.5c.7-1 .7-1.8 0-2.7"/>'
    ),
    transport: outlineIcon(
      '<path d="M5 16V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5V16"/>' +
      '<path d="M3.5 16h17v1.8a1.2 1.2 0 0 1-1.2 1.2h-1.1a1.2 1.2 0 0 1-1.2-1.2V17H7v.8A1.2 1.2 0 0 1 5.8 19H4.7a1.2 1.2 0 0 1-1.2-1.2V16Z"/>' +
      '<path d="M6 9h12M7 13h.01M17 13h.01"/>'
    ),
    shopping: outlineIcon(
      '<path d="M6.3 8h11.4l1 11.2a1.5 1.5 0 0 1-1.5 1.6H6.8a1.5 1.5 0 0 1-1.5-1.6L6.3 8Z"/>' +
      '<path d="M9 9V6.5a3 3 0 0 1 6 0V9"/>'
    ),
    entertainment: outlineIcon(
      '<path d="M7.4 8h9.2a4.5 4.5 0 0 1 4.1 6.3l-1.1 3a2.2 2.2 0 0 1-3.8.7L14.1 15H9.9l-1.7 3a2.2 2.2 0 0 1-3.8-.7l-1.1-3A4.5 4.5 0 0 1 7.4 8Z"/>' +
      '<path d="M8.5 11.5v3M7 13h3M15.5 11.8h.01M18 13.5h.01"/>'
    ),
    more: outlineIcon(
      '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>'
    ),

    // 收入分类图标
    living: outlineIcon(
      '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.4"/>' +
      '<path d="M6.5 9.5v.01M17.5 14.5v.01"/>'
    ),
    partTime: outlineIcon(
      '<rect x="3" y="7" width="18" height="12.5" rx="2.5"/>' +
      '<path d="M8.5 7V5.7A1.7 1.7 0 0 1 10.2 4h3.6a1.7 1.7 0 0 1 1.7 1.7V7M3 12h18M10 12v2.3h4V12"/>'
    ),
    redPacket: outlineIcon(
      '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/>' +
      '<path d="M5.5 8.2c3 2.7 4.9 4 6.5 4s3.5-1.3 6.5-4"/>' +
      '<circle cx="12" cy="12.3" r="2"/><path d="M12 11.2v2.3"/>'
    ),

    // 列表删除按钮
    trash: outlineIcon(
      '<path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/>' +
      '<path d="M7 7l.8 11.2A1.8 1.8 0 0 0 9.6 20h4.8a1.8 1.8 0 0 0 1.8-1.8L17 7M10 11v5M14 11v5"/>'
    ),

    // 轻提示图标
    check: outlineIcon('<path d="m5.5 12.5 4.2 4.2L18.5 7.8"/>'),
    alert: outlineIcon('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>')
  };

  /**
   * 内置分类配置：
   * name   —— 分类名称（会显示在界面和写入 localStorage）
   * icon   —— 分类图标
   * color  —— 图标主色、分类选中时的描边色
   * bg     —— 图标底色
   * chartColor —— 支出分类在饼图中的颜色（仅支出分类会用到）
   */
  const CATEGORY_GROUPS = {
    expense: [
      { name: '餐饮', icon: ICONS.food, color: '#2563eb', bg: '#eaf2ff', chartColor: '#2563eb' },
      { name: '交通', icon: ICONS.transport, color: '#0ea5e9', bg: '#e8f6ff', chartColor: '#0ea5e9' },
      { name: '购物', icon: ICONS.shopping, color: '#4f46e5', bg: '#eef0ff', chartColor: '#6366f1' },
      { name: '娱乐', icon: ICONS.entertainment, color: '#8b5cf6', bg: '#f3eeff', chartColor: '#8b5cf6' },
      { name: '其他', icon: ICONS.more, color: '#64748b', bg: '#eef2f7', chartColor: '#94a3b8' }
    ],
    income: [
      { name: '生活费', icon: ICONS.living, color: '#0891b2', bg: '#e6f6fb' },
      { name: '兼职', icon: ICONS.partTime, color: '#2563eb', bg: '#eaf2ff' },
      { name: '红包', icon: ICONS.redPacket, color: '#e15b76', bg: '#fff0f3' },
      { name: '其他', icon: ICONS.more, color: '#64748b', bg: '#eef2f7' }
    ]
  };

  /* ---------- 02. 全局状态与页面元素 ---------- */

  // 页面运行期间的临时状态；真正的账单数据在 state.bills 中，并会同步到 localStorage
  const state = {
    bills: [],                    // 所有账单记录
    activeTab: 'add',             // 当前页面：add / bills / stats
    billFilterDate: '',           // 账单页日期筛选（YYYY-MM-DD）；空字符串表示“全部”，不写入 localStorage
    currentType: 'expense',       // 当前正在记录的收支类型
    selectedCategory: '餐饮',     // 当前选中的分类
    aiLoading: false,             // AI 识别请求进行中标记，用于防止重复提交
    lastDeleted: null,            // 最近删除的一条账单，用于“撤销删除”
    stats: null,                  // 最近一次统计计算的结果
    charts: { expense: null, trend: null }, // 两个 ECharts 实例
    chartLibReady: false,         // ECharts 是否已经可用
    chartLibFailed: false,        // ECharts 主 CDN 与备用 CDN 是否都加载失败
    chartLibLoading: false,       // 是否正在加载备用 CDN
    resizeFrame: 0,               // 图表自适应 resize 的动画帧编号
    toastTimer: 0,                // 轻提示自动隐藏的定时器
    toastAction: null             // 轻提示右侧按钮（例如“撤销”）对应的回调
  };

  let els = {};

  /**
   * 集中缓存本页面会用到的 DOM 元素，避免每次操作都重复查询。
   */
  function cacheElements() {
    const byId = (id) => document.getElementById(id);

    els = {
      headerDate: byId('headerDate'),

      // 页面与导航
      pages: Array.from(document.querySelectorAll('.page')),
      navButtons: Array.from(document.querySelectorAll('.nav-btn')),

      // 记账页
      billForm: byId('billForm'),
      aiEntry: byId('aiEntry'),
      aiInput: byId('aiInput'),
      aiRecognizeBtn: byId('aiRecognizeBtn'),
      aiRecognizeLabel: byId('aiRecognizeLabel'),
      aiStatus: byId('aiStatus'),
      typeButtons: Array.from(document.querySelectorAll('.type-btn')),
      categoryGrid: byId('categoryGrid'),
      amountBox: byId('amountBox'),
      amountInput: byId('amountInput'),
      amountError: byId('amountError'),
      dateRow: byId('dateRow'),
      dateInput: byId('dateInput'),
      noteInput: byId('noteInput'),
      noteCount: byId('noteCount'),
      saveLabel: byId('saveLabel'),

      // 账单页
      billsMonthLabel: byId('billsMonthLabel'),
      billDateFilterAll: byId('billDateFilterAll'),
      billDateFilterButton: byId('billDateFilterButton'),
      billDateFilterLabel: byId('billDateFilterLabel'),
      billDateFilterInput: byId('billDateFilterInput'),
      billsBalance: byId('billsBalance'),
      billsBalanceHint: byId('billsBalanceHint'),
      billsIncome: byId('billsIncome'),
      billsExpense: byId('billsExpense'),
      billCount: byId('billCount'),
      billListTitle: byId('billListTitle'),
      billList: byId('billList'),
      billEmpty: byId('billEmpty'),
      billEmptyTitle: byId('billEmptyTitle'),
      billEmptyText: byId('billEmptyText'),
      emptyAddBtn: byId('emptyAddBtn'),

      // 统计页
      statsMonthLabel: byId('statsMonthLabel'),
      statsIncome: byId('statsIncome'),
      statsExpense: byId('statsExpense'),
      statsBalance: byId('statsBalance'),
      statsBalanceBadge: byId('statsBalanceBadge'),
      expenseChart: byId('expenseChart'),
      donutCenter: byId('donutCenter'),
      donutTotal: byId('donutTotal'),
      expenseEmpty: byId('expenseEmpty'),
      expenseStatus: byId('expenseStatus'),
      expenseLegend: byId('expenseLegend'),
      trendChart: byId('trendChart'),
      trendEmpty: byId('trendEmpty'),
      trendStatus: byId('trendStatus'),
      trendPeriod: byId('trendPeriod'),

      // 全局轻提示
      toast: byId('toast'),
      toastIcon: byId('toastIcon'),
      toastMessage: byId('toastMessage'),
      toastAction: byId('toastAction')
    };
  }

  /* ---------- 03. 通用工具函数 ---------- */

  // 数字补零：9 -> "09"
  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  // Date 对象 -> "YYYY-MM-DD"（使用本地时间，避免 toISOString 的时区偏移问题）
  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  // Date 对象 -> "YYYY-MM"
  function toMonthKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
  }

  // "YYYY-MM-DD" -> 本地零点的 Date 对象；不合法则返回 null
  function parseDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return null;
    }

    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);

    // 反向校验可排除 2026-02-31 这类看似合规、实际不存在的日期
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null;
    }

    return date;
  }

  // 例：2026年12月
  function formatMonthLabel(date) {
    return `${date.getFullYear()}年${date.getMonth() + 1}月`;
  }

  // 四舍五入到“分”，避免浮点数累加出现 0.30000000000000004 这样的尾差
  function roundMoney(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  /**
   * 把金额格式化为人民币字符串。
   * @param {number} value 金额
   * @param {boolean} showSign 是否在正数前显示“+”（用于账单列表区分收入）
   * @returns {string} 例如 ¥1,234.50、+¥100.00、-¥25.00
   */
  function formatMoney(value, showSign = false) {
    const number = Number(value) || 0;
    const sign = number < 0 ? '-' : showSign && number > 0 ? '+' : '';
    return `${sign}¥${moneyFormatter.format(Math.abs(number))}`;
  }

  // 百分比最多显示一位小数，如 36.5%、25%
  function formatPercent(value) {
    const rounded = Math.round((Number(value) || 0) * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
  }

  /**
   * 转义用户输入中的 HTML 特殊字符。
   * 备注是用户自由输入的文本，拼接到 innerHTML 前必须先转义，防止 XSS。
   */
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => {
      const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      };
      return entities[character];
    });
  }

  // 根据类型与名称找到分类配置；找不到时回退到“其他”，保证旧数据也能正常显示
  function getCategoryInfo(type, name) {
    const list = CATEGORY_GROUPS[type] || CATEGORY_GROUPS.expense;
    return list.find((category) => category.name === name) || list[list.length - 1];
  }

  // 生成账单唯一编号：时间戳 + 随机字符串，足够满足本地记账需求
  function createBillId() {
    return `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  // 汇总一组账单的总收入、总支出、结余与笔数
  function calculateSummary(bills) {
    let income = 0;
    let expense = 0;

    bills.forEach((bill) => {
      if (bill.type === 'income') {
        income += bill.amount;
      } else {
        expense += bill.amount;
      }
    });

    income = roundMoney(income);
    expense = roundMoney(expense);

    return {
      income,
      expense,
      balance: roundMoney(income - expense),
      count: bills.length
    };
  }

  /**
   * 排序规则：日期倒序（新的在前）；同一天内后保存的在前。
   * 不直接修改原数组，返回一份排序后的新数组。
   */
  function sortBills(bills) {
    return bills.slice().sort((a, b) => {
      if (a.date !== b.date) {
        return a.date < b.date ? 1 : -1;
      }
      if (a.createdAt !== b.createdAt) {
        return b.createdAt - a.createdAt;
      }
      return String(b.id).localeCompare(String(a.id));
    });
  }

  /* ---------- 04. localStorage 数据读写 ---------- */

  /**
   * 校验并整理单条账单数据。
   * 这样即使 localStorage 被手动修改过，页面也只会使用结构正确的数据。
   */
  function normalizeBill(raw, usedIds) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }

    const type = raw.type === 'income' || raw.type === 'expense' ? raw.type : null;
    if (!type) {
      return null;
    }

    const amount = roundMoney(Number(raw.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
      return null;
    }

    const date = typeof raw.date === 'string' ? raw.date.trim() : '';
    const dateObj = parseDateKey(date);
    if (!dateObj) {
      return null;
    }

    // 分类必须在对应类型的内置分类里；旧数据中未知的分类统一归入“其他”
    const allowedNames = CATEGORY_GROUPS[type].map((category) => category.name);
    const category = allowedNames.includes(raw.category) ? raw.category : '其他';

    // 压缩多余空白，并限制备注长度
    const note = typeof raw.note === 'string'
      ? raw.note.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX_LENGTH)
      : '';

    // 保证 id 唯一，便于删除时准确找到对应记录
    let id = typeof raw.id === 'string' && /^[\w-]{1,80}$/.test(raw.id) ? raw.id : '';
    while (!id || usedIds.has(id)) {
      id = createBillId();
    }
    usedIds.add(id);

    let createdAt = Number(raw.createdAt);
    if (!Number.isFinite(createdAt) || createdAt <= 0) {
      createdAt = dateObj.getTime();
    }

    return { id, type, category, amount, date, note, createdAt };
  }

  /**
   * 从 localStorage 读取账单。
   * 读取失败、JSON 损坏或不是数组时都安全返回空数组，不影响页面打开。
   */
  function loadBillsFromStorage() {
    let rawText;

    try {
      rawText = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      console.warn('读取本地账单失败：', error);
      return [];
    }

    if (!rawText) {
      return [];
    }

    try {
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return [];
      }

      const usedIds = new Set();
      return parsed
        .map((item) => normalizeBill(item, usedIds))
        .filter(Boolean);
    } catch (error) {
      console.warn('本地账单格式异常，已忽略无法解析的数据：', error);
      return [];
    }
  }

  /**
   * 把当前 state.bills 写回 localStorage。
   * 浏览器禁用存储或空间已满时会抛出异常，这里返回 false 交给调用方处理。
   */
  function persistBills() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.bills));
      return true;
    } catch (error) {
      console.warn('保存账单到 localStorage 失败：', error);
      return false;
    }
  }

  /* ---------- 05. 页面渲染：分类、账单、统计 ---------- */

  // 更新顶部“12月22日 周二”的日期显示
  function updateHeaderDate() {
    const now = new Date();
    els.headerDate.textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS_SHORT[now.getDay()]}`;
    els.headerDate.setAttribute('datetime', toDateKey(now));
  }

  // 根据当前收支类型渲染分类按钮
  function renderCategories() {
    const categories = CATEGORY_GROUPS[state.currentType];

    // 若当前选中的分类不属于该类型，则自动选中第一个分类
    if (!categories.some((category) => category.name === state.selectedCategory)) {
      state.selectedCategory = categories[0].name;
    }

    els.categoryGrid.dataset.type = state.currentType;
    els.categoryGrid.innerHTML = categories.map((category) => {
      const isSelected = category.name === state.selectedCategory;
      return (
        `<button type="button" class="category-btn${isSelected ? ' is-selected' : ''}" ` +
        `data-category="${escapeHtml(category.name)}" role="radio" aria-checked="${isSelected}" ` +
        `tabindex="${isSelected ? '0' : '-1'}" ` +
        `style="--cat-color:${category.color};--cat-bg:${category.bg}">` +
        `<span class="category-icon" aria-hidden="true">${category.icon}</span>` +
        `<span class="category-name">${escapeHtml(category.name)}</span>` +
        '</button>'
      );
    }).join('');
  }

  // 选中某个分类（不重新渲染 DOM，因此键盘焦点不会丢失）
  function selectCategory(name) {
    const exists = CATEGORY_GROUPS[state.currentType].some((category) => category.name === name);
    if (!exists) {
      return;
    }

    state.selectedCategory = name;
    els.categoryGrid.querySelectorAll('.category-btn').forEach((button) => {
      const isSelected = button.dataset.category === name;
      button.classList.toggle('is-selected', isSelected);
      button.setAttribute('aria-checked', String(isSelected));
      button.tabIndex = isSelected ? 0 : -1;
    });
  }

  // 切换“支出 / 收入”类型
  function setEntryType(type) {
    if (!CATEGORY_GROUPS[type] || state.currentType === type) {
      return;
    }

    state.currentType = type;
    state.selectedCategory = CATEGORY_GROUPS[type][0].name;

    // 更新表单的 data-type，用于驱动收入模式下的青蓝色强调样式
    els.billForm.dataset.type = type;

    els.typeButtons.forEach((button) => {
      const isActive = button.dataset.type === type;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', String(isActive));
    });

    els.saveLabel.textContent = `保存这笔${TYPE_LABELS[type]}`;
    renderCategories();
    clearAmountError();
  }

  // 分类键盘操作：方向键切换、Home / End 跳到首尾（符合单选组的使用习惯）
  function handleCategoryKeys(event) {
    const supportedKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!supportedKeys.includes(event.key)) {
      return;
    }

    const buttons = Array.from(els.categoryGrid.querySelectorAll('.category-btn'));
    const currentIndex = buttons.indexOf(document.activeElement);
    if (currentIndex < 0) {
      return;
    }

    event.preventDefault();

    let nextIndex = currentIndex;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    }

    const nextButton = buttons[nextIndex];
    nextButton.focus();
    selectCategory(nextButton.dataset.category);
  }

  /**
   * 把单条账单渲染成 HTML 字符串。
   * 每条账单都完整显示：分类、金额、日期、备注，以及右侧的删除按钮。
   */
  function renderBillItem(bill) {
    const category = getCategoryInfo(bill.type, bill.category);
    const noteText = bill.note || '未填写备注';
    const noteClass = bill.note ? '' : ' is-empty';
    // 支出前显示“-”，收入前显示“+”。金额本身始终以正数存储，符号只用于展示。
    const amountText = bill.type === 'income'
      ? formatMoney(bill.amount, true)
      : formatMoney(-bill.amount);
    const ariaText =
      `${category.name}，${TYPE_LABELS[bill.type]} ${formatMoney(bill.amount)}，` +
      `日期 ${bill.date}，${bill.note ? `备注：${bill.note}` : '无备注'}`;

    return (
      `<article class="bill-item" data-id="${escapeHtml(bill.id)}" aria-label="${escapeHtml(ariaText)}">` +
        `<div class="bill-cat-icon" style="--cat-color:${category.color};--cat-bg:${category.bg}" aria-hidden="true">${category.icon}</div>` +
        '<div class="bill-info">' +
          `<h3 class="bill-name">${escapeHtml(category.name)}</h3>` +
          `<p class="bill-note${noteClass}" title="${escapeHtml(noteText)}">${escapeHtml(noteText)}</p>` +
          `<p class="bill-time"><time datetime="${bill.date}">${bill.date}</time></p>` +
        '</div>' +
        `<span class="bill-amount num ${bill.type}">${amountText}</span>` +
        `<button type="button" class="delete-btn" data-action="delete" data-id="${escapeHtml(bill.id)}" ` +
        `aria-label="删除 ${escapeHtml(ariaText)}" title="删除这条账单">${ICONS.trash}</button>` +
      '</article>'
    );
  }

  /**
   * 把已经排好序的账单按日期分组。
   * 每个日期上方展示“几月几日 + 星期 + 今天/昨天”，右侧展示当天的收支小计。
   */
  function renderBillGroups(sortedBills) {
    const grouped = new Map();
    sortedBills.forEach((bill) => {
      if (!grouped.has(bill.date)) {
        grouped.set(bill.date, []);
      }
      grouped.get(bill.date).push(bill);
    });

    const today = new Date();
    const todayKey = toDateKey(today);
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const yesterdayKey = toDateKey(yesterday);

    return Array.from(grouped.entries()).map(([date, billsOfDay]) => {
      const dateObj = parseDateKey(date);
      const monthDay = `${dateObj.getMonth() + 1}月${dateObj.getDate()}日`;

      let relativeLabel = '';
      if (date === todayKey) {
        relativeLabel = '今天';
      } else if (date === yesterdayKey) {
        relativeLabel = '昨天';
      }

      const daySummary = calculateSummary(billsOfDay);
      const dayTotals = [];
      if (daySummary.expense > 0) {
        dayTotals.push(`支 ${formatMoney(daySummary.expense)}`);
      }
      if (daySummary.income > 0) {
        dayTotals.push(`收 ${formatMoney(daySummary.income)}`);
      }

      return (
        `<section class="bill-group" aria-label="${monthDay}账单">` +
          '<div class="bill-group__head">' +
            '<div class="bill-date">' +
              `<strong>${monthDay}</strong>` +
              `<span>${WEEKDAYS_SHORT[dateObj.getDay()]}</span>` +
              (relativeLabel ? `<span class="relative-chip">${relativeLabel}</span>` : '') +
            '</div>' +
            `<span class="bill-day-total num">${dayTotals.join(' · ')}</span>` +
          '</div>' +
          `<div class="bill-group__card">${billsOfDay.map(renderBillItem).join('')}</div>` +
        '</section>'
      );
    }).join('');
  }

  /**
   * 把筛选日期格式化为右上角按钮上的短文案。
   * 例如 2026-12-21 -> “12月21日”；不是今年的日期会带上年份，避免跨年混淆。
   */
  function formatBillFilterDate(dateKey) {
    const date = parseDateKey(dateKey);
    if (!date) {
      return '';
    }

    const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
    return date.getFullYear() === new Date().getFullYear()
      ? monthDay
      : `${date.getFullYear()}年${monthDay}`;
  }

  /**
   * 同步账单页日期筛选控件的显示状态：
   * 未筛选时“全部”高亮；选定日期后“日期”按钮高亮并显示所选日期。
   */
  function syncBillDateFilterUI() {
    const hasFilter = Boolean(state.billFilterDate);

    els.billDateFilterInput.value = state.billFilterDate;
    els.billDateFilterAll.classList.toggle('is-active', !hasFilter);
    els.billDateFilterAll.setAttribute('aria-pressed', String(!hasFilter));
    els.billDateFilterButton.classList.toggle('is-active', hasFilter);
    els.billDateFilterLabel.textContent = hasFilter
      ? formatBillFilterDate(state.billFilterDate)
      : '日期';
    els.billDateFilterButton.setAttribute(
      'aria-label',
      hasFilter
        ? `当前筛选日期为 ${state.billFilterDate}，点击更换日期`
        : '选择要筛选的日期'
    );
  }

  /**
   * 设置账单页日期筛选条件，并只重新渲染账单页。
   * 传入空字符串表示恢复“全部”账单；筛选日期只保存在内存中，刷新或重新打开后自动清空。
   */
  function applyBillDateFilter(dateKey) {
    state.billFilterDate = parseDateKey(dateKey) ? dateKey : '';
    renderBillsPage();
  }

  // 原生日期选择器选中日期后（或清空日期后）触发筛选
  function handleBillDateFilterChange() {
    applyBillDateFilter(els.billDateFilterInput.value);
  }

  // 点击右上角“日期”按钮：打开浏览器原生日历选择器
  function openBillDateFilterPicker() {
    openNativeDatePicker(els.billDateFilterInput);
  }

  /**
   * 渲染账单页：本月总支出、总收入、结余，以及按日期倒序排列的全部账单。
   * 本月收支始终按“当前自然月”的全部账单统计，不受日期筛选影响；
   * 下方列表则根据 state.billFilterDate 显示全部账单或指定日期的账单。
   */
  function renderBillsPage() {
    const now = new Date();
    const monthKey = toMonthKey(now);
    const sortedBills = sortBills(state.bills);
    const monthlyBills = sortedBills.filter((bill) => bill.date.slice(0, 7) === monthKey);
    const summary = calculateSummary(monthlyBills);

    els.billsMonthLabel.textContent = formatMonthLabel(now);
    els.billsBalance.textContent = formatMoney(summary.balance);
    els.billsIncome.textContent = formatMoney(summary.income);
    els.billsExpense.textContent = formatMoney(summary.expense);

    if (summary.count === 0) {
      els.billsBalanceHint.textContent = '这个月还没有收支记录';
    } else if (summary.balance > 0) {
      els.billsBalanceHint.textContent = `本月已记录 ${summary.count} 笔，结余为正`;
    } else if (summary.balance < 0) {
      els.billsBalanceHint.textContent = `本月已记录 ${summary.count} 笔，支出高于收入`;
    } else {
      els.billsBalanceHint.textContent = `本月已记录 ${summary.count} 笔，收支刚好相抵`;
    }

    // 根据当前筛选条件得到列表要展示的账单（汇总仍使用上面的 monthlyBills）
    const filterDate = state.billFilterDate;
    const isFiltered = Boolean(filterDate);
    const visibleBills = isFiltered
      ? sortedBills.filter((bill) => bill.date === filterDate)
      : sortedBills;

    syncBillDateFilterUI();
    els.billListTitle.textContent = isFiltered ? '当日账单' : '全部账单';
    els.billCount.textContent = `${visibleBills.length} 笔`;

    if (visibleBills.length === 0) {
      els.billList.innerHTML = '';
      els.billEmpty.hidden = false;
      els.billEmptyTitle.textContent = isFiltered ? '这一天没有账单' : '还没有账单';
      els.billEmptyText.innerHTML = isFiltered
        ? '换一个日期，或点击上方「全部」查看所有账单。'
        : '记下第一笔收支，<br>让每一分钱都有迹可循。';
      els.emptyAddBtn.hidden = isFiltered;
      return;
    }

    els.billEmpty.hidden = true;
    els.emptyAddBtn.hidden = false;
    els.billList.innerHTML = renderBillGroups(visibleBills);
  }

  /**
   * 构造“近 6 个月”的月份数组（包含当前月，按时间从早到晚排列），
   * 并把 state.bills 中属于这 6 个月的收入、支出分别累加进去。
   */
  function buildTrendMonths(referenceDate) {
    const months = [];

    for (let offset = 5; offset >= 0; offset -= 1) {
      // 用“年、月、1日”构造 Date，可自动处理跨年与不同月份天数的差异
      const date = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - offset, 1);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;

      months.push({
        key: `${year}-${pad2(month)}`,
        year,
        month,
        income: 0,
        expense: 0
      });
    }

    const indexByKey = new Map(months.map((item, index) => [item.key, index]));

    state.bills.forEach((bill) => {
      const index = indexByKey.get(bill.date.slice(0, 7));
      if (index === undefined) {
        return;
      }

      if (bill.type === 'income') {
        months[index].income += bill.amount;
      } else {
        months[index].expense += bill.amount;
      }
    });

    months.forEach((item) => {
      item.income = roundMoney(item.income);
      item.expense = roundMoney(item.expense);
    });

    return months;
  }

  /**
   * 渲染统计页：三张数字卡片、支出分类占比数据、近 6 个月趋势数据。
   * 图表的真实绘制工作由后面的 ECharts 函数完成。
   */
  function renderStatsPage() {
    const now = new Date();
    const monthKey = toMonthKey(now);
    const monthlyBills = state.bills.filter((bill) => bill.date.slice(0, 7) === monthKey);
    const summary = calculateSummary(monthlyBills);

    els.statsMonthLabel.textContent = formatMonthLabel(now);
    els.statsIncome.textContent = formatMoney(summary.income);
    els.statsExpense.textContent = formatMoney(summary.expense);
    els.statsBalance.textContent = formatMoney(summary.balance);

    if (summary.count === 0) {
      els.statsBalanceBadge.textContent = '暂无记录';
    } else if (summary.balance > 0) {
      els.statsBalanceBadge.textContent = '收支有余';
    } else if (summary.balance < 0) {
      els.statsBalanceBadge.textContent = '本月超支';
    } else {
      els.statsBalanceBadge.textContent = '收支平衡';
    }

    // 把本月支出按内置分类顺序汇总，只保留金额大于 0 的分类用于画饼图
    const expenseCategories = CATEGORY_GROUPS.expense;
    const categoryTotals = expenseCategories.map(() => 0);

    monthlyBills.forEach((bill) => {
      if (bill.type !== 'expense') {
        return;
      }
      const index = expenseCategories.findIndex((category) => category.name === bill.category);
      if (index >= 0) {
        categoryTotals[index] = roundMoney(categoryTotals[index] + bill.amount);
      }
    });

    const totalExpense = summary.expense;
    const breakdown = expenseCategories
      .map((category, index) => ({
        name: category.name,
        value: categoryTotals[index],
        percent: totalExpense > 0
          ? Math.round((categoryTotals[index] / totalExpense) * 1000) / 10
          : 0,
        color: category.chartColor || category.color
      }))
      .filter((item) => item.value > 0);

    els.donutTotal.textContent = formatMoney(totalExpense);
    els.expenseLegend.innerHTML = breakdown.map((item) => (
      '<li class="legend-item">' +
        `<span class="legend-dot" style="--dot-color:${item.color}" aria-hidden="true"></span>` +
        '<div class="legend-copy">' +
          '<div class="legend-top">' +
            `<span class="legend-name">${escapeHtml(item.name)}</span>` +
            `<span class="legend-percent num">${formatPercent(item.percent)}</span>` +
          '</div>' +
          `<div class="legend-amount num">${formatMoney(item.value)}</div>` +
        '</div>' +
      '</li>'
    )).join('');

    // 给图表容器补上可读的替代文本，方便读屏软件理解统计结果
    els.expenseChart.setAttribute(
      'aria-label',
      breakdown.length > 0
        ? `本月支出分类占比饼图：${breakdown.map((item) => `${item.name}${formatPercent(item.percent)}，${formatMoney(item.value)}`).join('；')}`
        : '本月暂无支出分类占比数据'
    );

    // 近 6 个月收支趋势
    const months = buildTrendMonths(now);
    const hasTrend = months.some((item) => item.income > 0 || item.expense > 0);
    const firstMonth = months[0];
    const lastMonth = months[months.length - 1];
    const periodText = firstMonth.year === lastMonth.year
      ? `${firstMonth.year}年${firstMonth.month}月 - ${lastMonth.month}月`
      : `${firstMonth.year}年${firstMonth.month}月 - ${lastMonth.year}年${lastMonth.month}月`;

    els.trendPeriod.textContent = `${periodText} · 收入与支出变化`;
    els.trendChart.setAttribute(
      'aria-label',
      hasTrend
        ? `近六个月收支趋势折线图：${months.map((item) => `${item.year}年${item.month}月收入${formatMoney(item.income)}，支出${formatMoney(item.expense)}`).join('；')}`
        : '近六个月暂无收支趋势数据'
    );

    // 缓存计算结果，供 ECharts 绘制函数读取
    state.stats = {
      summary,
      breakdown,
      totalExpense,
      months,
      hasTrend
    };

    syncChartViewState();

    // 如果两个图表实例已经创建，数据变化后立刻重新 setOption
    if (state.charts.expense && state.charts.trend) {
      updateCharts();
    }
  }

  // 同时刷新账单页与统计页（记账、删除、撤销、切换页面时都会调用）
  function renderAll() {
    renderBillsPage();
    renderStatsPage();
  }

  /* ---------- 06. ECharts 图表 ---------- */

  // 判断 ECharts 是否已经成功加载
  function hasECharts() {
    return Boolean(window.echarts && typeof window.echarts.init === 'function');
  }

  /**
   * 根据“图表库是否就绪、是否有数据”来切换图例、环形图中心文字以及空状态的显示。
   */
  function syncChartViewState() {
    if (!state.stats) {
      return;
    }

    const hasExpense = state.stats.breakdown.length > 0;
    const hasTrend = state.stats.hasTrend;
    const isReady = state.chartLibReady;
    const isFailed = state.chartLibFailed;

    // 先重置所有覆盖层，再按当前状态逐一显示
    els.expenseEmpty.hidden = true;
    els.trendEmpty.hidden = true;
    els.expenseStatus.hidden = true;
    els.trendStatus.hidden = true;

    els.expenseLegend.hidden = !hasExpense;
    els.donutCenter.hidden = !(hasExpense && isReady && !isFailed);

    if (isFailed) {
      // 主 CDN 和备用 CDN 都失败：提示联网后刷新，同时仍保留图例数据
      setChartStatus(els.expenseStatus, '图表加载失败，请检查网络后刷新页面重试', true);
      setChartStatus(els.trendStatus, '图表加载失败，请检查网络后刷新页面重试', true);
      return;
    }

    if (!isReady) {
      setChartStatus(els.expenseStatus, '图表加载中…', false);
      setChartStatus(els.trendStatus, '图表加载中…', false);
      return;
    }

    els.expenseEmpty.hidden = hasExpense;
    els.trendEmpty.hidden = hasTrend;
  }

  // 设置加载 / 错误提示的文案与样式
  function setChartStatus(element, message, isError) {
    element.textContent = message;
    element.classList.toggle('is-error', Boolean(isError));
    element.hidden = false;
  }

  /**
   * 加载一份备用 CDN 脚本，返回 Promise<boolean>。
   * 成功时 resolve(true)，网络失败时移除脚本标签并 resolve(false)。
   */
  function loadScript(url) {
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => {
        script.remove();
        resolve(false);
      };
      document.head.appendChild(script);
    });
  }

  // 依次尝试备用 CDN，直到 ECharts 全局对象可用
  async function tryLoadFallbackECharts() {
    for (const url of ECHARTS_FALLBACK_URLS) {
      const loaded = await loadScript(url);
      if (loaded && hasECharts()) {
        return true;
      }
    }
    return false;
  }

  /**
   * 首次进入统计页、或者窗口尺寸变化后调用：
   * 确保 ECharts 已加载，然后创建两个图表实例并绘制最新数据。
   */
  function ensureCharts() {
    if (state.activeTab !== 'stats') {
      return;
    }

    if (state.chartLibFailed) {
      syncChartViewState();
      return;
    }

    // 已经加载好 ECharts：创建（或复用）图表实例，并绘制最新数据
    if (state.chartLibReady) {
      const ready = setupCharts();
      if (ready) {
        updateCharts();
      }
      syncChartViewState();
      if (ready) {
        scheduleChartResize();
      }
      return;
    }

    if (state.chartLibLoading) {
      return;
    }

    // index.html 中的主 CDN 已经成功执行
    if (hasECharts()) {
      state.chartLibReady = true;
      const ready = setupCharts();
      if (ready) {
        updateCharts();
        scheduleChartResize();
      }
      syncChartViewState();
      return;
    }

    // 主 CDN 加载失败：动态尝试备用 CDN
    state.chartLibLoading = true;
    syncChartViewState();

    tryLoadFallbackECharts().then((loaded) => {
      state.chartLibLoading = false;

      if (loaded && hasECharts()) {
        state.chartLibReady = true;
        state.chartLibFailed = false;
      } else {
        state.chartLibReady = false;
        state.chartLibFailed = true;
      }

      // 用户此时可能已经切到别的页面，只有仍停留在统计页才立刻初始化
      if (state.chartLibReady && state.activeTab === 'stats') {
        const ready = setupCharts();
        if (ready) {
          updateCharts();
          scheduleChartResize();
        }
      }

      syncChartViewState();
    });
  }

  /**
   * 创建 ECharts 实例。
   * 必须在统计页显示且容器已有实际宽高之后调用，否则图表会得到 0 尺寸。
   */
  function setupCharts() {
    if (!state.chartLibReady || state.activeTab !== 'stats' || !hasECharts()) {
      return false;
    }

    try {
      if (!state.charts.expense) {
        state.charts.expense = window.echarts.init(els.expenseChart, null, { renderer: 'canvas' });
        state.charts.trend = window.echarts.init(els.trendChart, null, { renderer: 'canvas' });
      }
      return true;
    } catch (error) {
      console.warn('初始化 ECharts 失败：', error);
      state.chartLibReady = false;
      state.chartLibFailed = true;
      return false;
    }
  }

  // 用 requestAnimationFrame 合并多次 resize 调用，避免频繁重绘
  function scheduleChartResize() {
    if (state.resizeFrame) {
      window.cancelAnimationFrame(state.resizeFrame);
    }

    state.resizeFrame = window.requestAnimationFrame(() => {
      state.resizeFrame = 0;
      if (state.charts.expense) {
        state.charts.expense.resize();
      }
      if (state.charts.trend) {
        state.charts.trend.resize();
      }
    });
  }

  /**
   * 生成支出分类占比环形饼图的 ECharts 配置。
   * @param {Array} breakdown 形如 [{ name, value, percent, color }] 的分类汇总
   */
  function buildExpenseChartOption(breakdown) {
    const data = breakdown.map((item) => ({
      name: item.name,
      value: item.value,
      itemStyle: { color: item.color }
    }));

    return {
      animationDuration: 650,
      animationEasing: 'cubicOut',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: '#ffffff',
        borderColor: '#dfeaf8',
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: '#284667', fontSize: 12 },
        extraCssText: 'border-radius:14px;box-shadow:0 12px 30px rgba(30,64,175,.14);',
        formatter: (params) => {
          // 分类名来自内置配置，这里仍做一次转义，保持与账单备注相同的安全标准
          return (
            `<div class="chart-tooltip-title">${escapeHtml(params.name)}</div>` +
            `<div class="chart-tooltip-row"><span>${params.marker} 支出金额</span><strong>${formatMoney(params.value)}</strong></div>` +
            `<div class="chart-tooltip-row"><span>占本月支出</span><strong>${formatPercent(Number(params.percent))}</strong></div>`
          );
        }
      },
      series: [
        {
          name: '支出分类',
          type: 'pie',
          radius: ['58%', '82%'],
          center: ['50%', '50%'],
          startAngle: 90,
          minAngle: 3,
          label: { show: false },
          labelLine: { show: false },
          itemStyle: {
            borderColor: '#ffffff',
            borderWidth: 3,
            borderRadius: 7
          },
          emphasis: {
            scale: true,
            scaleSize: 4,
            itemStyle: {
              shadowBlur: 14,
              shadowColor: 'rgba(37, 99, 235, 0.2)'
            }
          },
          data
        }
      ]
    };
  }

  // 把 Y 轴数字压缩成适合小屏显示的文本：10000 -> 1万，1200 -> 1200
  function formatAxisAmount(value) {
    const number = Number(value);

    if (number === 0) {
      return '0';
    }
    if (Math.abs(number) >= 10000) {
      return `${parseFloat((number / 10000).toFixed(1))}万`;
    }
    if (Number.isInteger(number)) {
      return String(number);
    }
    return String(parseFloat(number.toFixed(1)));
  }

  /**
   * 生成近 6 个月收支趋势折线图的 ECharts 配置。
   * @param {Array} months 由 buildTrendMonths 生成的 6 个月数据
   */
  function buildTrendChartOption(months) {
    const labels = months.map((item) => `${item.month}月`);

    // 两条折线下方使用由浅到透明的渐变面积，画面更轻盈
    const makeAreaGradient = (startColor, endColor) => {
      return new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: startColor },
        { offset: 1, color: endColor }
      ]);
    };

    const makeLineSeries = (name, key, color, areaStart, areaEnd) => ({
      name,
      type: 'line',
      smooth: 0.35,
      symbol: 'circle',
      symbolSize: 7,
      showSymbol: true,
      data: months.map((item) => item[key]),
      lineStyle: { width: 3, color },
      itemStyle: { color, borderColor: '#ffffff', borderWidth: 2 },
      emphasis: { focus: 'series', scale: true },
      areaStyle: { color: makeAreaGradient(areaStart, areaEnd) }
    });

    return {
      animationDuration: 700,
      animationEasing: 'cubicOut',
      color: ['#38bdf8', '#2563eb'],
      legend: {
        top: 0,
        right: 0,
        itemWidth: 16,
        itemHeight: 7,
        itemGap: 16,
        icon: 'roundRect',
        textStyle: { color: '#637b9b', fontSize: 12, fontWeight: 600 },
        data: ['收入', '支出']
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: '#ffffff',
        borderColor: '#dfeaf8',
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: '#284667', fontSize: 12 },
        extraCssText: 'border-radius:14px;box-shadow:0 12px 30px rgba(30,64,175,.14);',
        axisPointer: {
          type: 'line',
          lineStyle: { color: '#c9dbf6', width: 1, type: 'dashed' }
        },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          if (list.length === 0) {
            return '';
          }

          const month = months[list[0].dataIndex];
          const rows = list.map((item) => {
            const seriesName = escapeHtml(item.seriesName);
            const value = Number(item.value) || 0;
            return (
              '<div class="chart-tooltip-row">' +
                `<span>${item.marker}${seriesName}</span>` +
                `<strong>${formatMoney(value)}</strong>` +
              '</div>'
            );
          }).join('');

          return `<div class="chart-tooltip-title">${month.year}年${month.month}月</div>${rows}`;
        }
      },
      grid: { left: 4, right: 12, top: 38, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisLine: { lineStyle: { color: '#dce8f7' } },
        axisTick: { show: false },
        axisLabel: { color: '#8296b2', fontSize: 11, margin: 12, interval: 0 }
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#93a6c0',
          fontSize: 10.5,
          formatter: (value) => `¥${formatAxisAmount(value)}`
        },
        splitLine: { lineStyle: { color: '#eaf2fb', type: 'dashed' } }
      },
      series: [
        makeLineSeries('收入', 'income', '#38bdf8', 'rgba(56, 189, 248, 0.17)', 'rgba(56, 189, 248, 0)'),
        makeLineSeries('支出', 'expense', '#2563eb', 'rgba(37, 99, 235, 0.17)', 'rgba(37, 99, 235, 0)')
      ]
    };
  }

  // 根据 state.stats 的最新数据更新两个 ECharts 图表；没有数据时清空画布，显示空状态
  function updateCharts() {
    if (!state.charts.expense || !state.charts.trend || !state.stats) {
      return;
    }

    if (state.stats.breakdown.length > 0) {
      state.charts.expense.setOption(buildExpenseChartOption(state.stats.breakdown), true);
    } else {
      state.charts.expense.clear();
    }

    if (state.stats.hasTrend) {
      state.charts.trend.setOption(buildTrendChartOption(state.stats.months), true);
    } else {
      state.charts.trend.clear();
    }
  }

  /* ---------- 07. 记账页交互 ---------- */

  // 清空金额错误提示
  function clearAmountError() {
    els.amountError.textContent = '';
    els.amountError.hidden = true;
    els.amountBox.classList.remove('has-error', 'shake');
    els.amountInput.removeAttribute('aria-invalid');
  }

  // 展示金额错误提示，并让金额框轻轻抖动以吸引注意
  function showAmountError(message) {
    els.amountError.textContent = message;
    els.amountError.hidden = false;
    els.amountInput.setAttribute('aria-invalid', 'true');
    els.amountBox.classList.add('has-error');
    els.amountBox.classList.remove('shake');

    // 读取一次布局属性（强制浏览器重排），使连续校验失败时抖动动画可以重新播放
    void els.amountBox.offsetWidth;
    els.amountBox.classList.add('shake');
    els.amountInput.focus();
  }

  /**
   * 清洗金额输入：只保留数字和一个小数点，限制整数部分最多 7 位、小数最多 2 位。
   * 这样用户无论用键盘还是手机数字键盘输入，都不会产生非法金额。
   */
  function sanitizeAmount(rawValue) {
    let value = String(rawValue).replace(/[^\d.]/g, '');

    if (value.startsWith('.')) {
      value = `0${value}`;
    }

    const dotIndex = value.indexOf('.');
    let integerPart = dotIndex === -1 ? value : value.slice(0, dotIndex);
    let decimalPart = dotIndex === -1 ? '' : value.slice(dotIndex + 1).replace(/\./g, '');

    integerPart = integerPart.replace(/^0+(?=\d)/, '').slice(0, 7);
    decimalPart = decimalPart.slice(0, 2);

    if (dotIndex === -1) {
      return integerPart;
    }

    return `${integerPart || '0'}.${decimalPart}`;
  }

  // 金额输入事件：实时清洗并清除之前的错误状态
  function handleAmountInput() {
    const sanitized = sanitizeAmount(els.amountInput.value);
    if (els.amountInput.value !== sanitized) {
      els.amountInput.value = sanitized;
    }
    clearAmountError();
  }

  // 校验金额输入框，合法则返回保留两位小数的数字，否则显示错误并返回 null
  function validateAmount() {
    const raw = els.amountInput.value.trim();

    if (raw === '') {
      showAmountError('请先输入金额');
      return null;
    }

    if (!/^\d+(?:\.\d{0,2})?$/.test(raw)) {
      showAmountError('请输入正确的金额，最多保留两位小数');
      return null;
    }

    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) {
      showAmountError('金额需要大于 0 元');
      return null;
    }

    if (amount > MAX_AMOUNT) {
      showAmountError('单笔金额不能超过 9,999,999.99 元');
      return null;
    }

    return roundMoney(amount);
  }

  // 更新备注字数提示，例如 5/30
  function updateNoteCount() {
    els.noteCount.textContent = `${els.noteInput.value.length}/${NOTE_MAX_LENGTH}`;
  }

  // 页面加载时把日期输入框填为本地“今天”，原生 date 控件的值格式为 YYYY-MM-DD
  function fillTodayDate() {
    els.dateInput.value = toDateKey(new Date());
  }

  /**
   * 主动打开浏览器原生的日期选择器。
   * 现代浏览器调用 showPicker()；不支持时退回聚焦输入框，仍可通过键盘或系统控件选择。
   * 记账页的日期行与账单页的日期筛选共用这个函数。
   */
  function openNativeDatePicker(input) {
    if (!input) {
      return;
    }

    // 点中原生日历图标时控件已经展开，避免重复唤起
    try {
      if (input.matches(':open')) {
        return;
      }
    } catch (error) {
      // 个别旧浏览器不支持 :open 选择器，忽略后继续尝试 showPicker()
    }

    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
        return;
      } catch (error) {
        // 浏览器策略可能禁止脚本唤起原生控件，此时退回普通聚焦
      }
    }

    input.focus();
  }

  // 点击记账页的日期输入框、标签或整行时，弹出原生日历
  function openDatePicker() {
    openNativeDatePicker(els.dateInput);
  }

  /**
   * 提交记账表单：
   * 1) 校验金额与日期；2) 生成账单对象并写入 state.bills；
   * 3) 同步写入 localStorage 的 billList；4) 清空金额和备注，刷新账单与统计。
   */
  function handleSubmit(event) {
    event.preventDefault();

    const amount = validateAmount();
    if (amount === null) {
      return;
    }

    // 直接读取 <input type="date"> 的 YYYY-MM-DD 值，写入账单的 date 字段
    const date = els.dateInput.value.trim();
    if (!parseDateKey(date)) {
      showToast('请选择正确的账单日期', { tone: 'error', duration: 3000 });
      els.dateInput.focus();
      return;
    }

    const note = els.noteInput.value.trim().slice(0, NOTE_MAX_LENGTH);

    const newBill = {
      id: createBillId(),
      type: state.currentType,
      category: state.selectedCategory,
      amount,
      date,
      note,
      createdAt: Date.now()
    };

    // 先保存旧数组，万一 localStorage 写入失败可以完整回滚内存数据
    const previousBills = state.bills;
    state.bills = sortBills([...state.bills, newBill]);

    if (!persistBills()) {
      state.bills = previousBills;
      showToast('保存失败，请检查浏览器是否允许本地存储', { tone: 'error', duration: 3600 });
      return;
    }

    // 保存成功：清空金额与备注，保留类型、分类和日期，方便继续记下一笔
    els.amountInput.value = '';
    els.noteInput.value = '';
    updateNoteCount();
    clearAmountError();
    // 保存成功后清除 AI 识别提示，避免仍显示“请核对后点击保存”
    if (!state.aiLoading) {
      setAiStatus('');
    }

    // 刷新账单页与统计页（即使它们当前隐藏，切过去时也能直接看到最新数据）
    renderAll();

    showToast(`已记下一笔${TYPE_LABELS[newBill.type]}`);
  }

  /* ---------- AI 智能记账（记账页） ---------- */

  // 更新识别框下方的状态提示；传入空字符串时隐藏提示
  function setAiStatus(message, tone = 'info') {
    els.aiStatus.classList.remove('is-loading', 'is-success', 'is-error');
    if (!message) {
      els.aiStatus.hidden = true;
      els.aiStatus.textContent = '';
      return;
    }

    if (tone === 'loading') {
      els.aiStatus.classList.add('is-loading');
    } else if (tone === 'success') {
      els.aiStatus.classList.add('is-success');
    } else if (tone === 'error') {
      els.aiStatus.classList.add('is-error');
    }

    els.aiStatus.textContent = message;
    els.aiStatus.hidden = false;
  }

  // 切换“识别中”状态：禁用按钮、显示转圈并同步无障碍属性和文案
  function setAiLoading(isLoading) {
    state.aiLoading = isLoading;
    els.aiRecognizeBtn.disabled = isLoading;
    els.aiRecognizeBtn.classList.toggle('is-loading', isLoading);
    els.aiRecognizeBtn.setAttribute('aria-busy', String(isLoading));
    els.aiEntry.setAttribute('aria-busy', String(isLoading));
    els.aiRecognizeLabel.textContent = isLoading ? '识别中' : '识别';
  }

  // 把 DeepSeek 接口的 HTTP 状态码转换成用户容易理解的中文提示
  function getDeepSeekHttpError(status) {
    if (status === 400) {
      return '请求内容有误，请换一种说法再试。';
    }
    if (status === 401) {
      return 'API Key 无效，请检查 app.js 顶部的 DEEPSEEK_API_KEY。';
    }
    if (status === 402) {
      return 'DeepSeek 账户余额不足，请充值后再试。';
    }
    if (status === 422) {
      return '请求内容无法处理，请换一种说法再试。';
    }
    if (status === 429) {
      return '请求过于频繁，请稍后再试。';
    }
    if (status >= 500) {
      return 'DeepSeek 服务暂时不可用，请稍后再试。';
    }
    return `识别失败（HTTP ${status}），请稍后再试。`;
  }

  /**
   * 调用 DeepSeek 官方聊天接口。
   * 使用 OpenAI 兼容的 /chat/completions 请求格式，并开启 JSON Output。
   * 官方文档：https://api-docs.deepseek.com/zh-cn/
   */
  async function requestAiBill(sentence) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT);

    try {
      const response = await fetch(DEEPSEEK_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${DEEPSEEK_API_KEY.trim()}`
        },
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          messages: [
            { role: 'system', content: AI_SYSTEM_PROMPT },
            { role: 'user', content: `用户原话：${sentence}` }
          ],
          temperature: 0,
          max_tokens: 200,
          stream: false,
          // 要求接口只返回 JSON 对象，降低解析失败的概率
          response_format: { type: 'json_object' }
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        let apiMessage = '';
        try {
          const errorData = await response.json();
          apiMessage = errorData && errorData.error && errorData.error.message
            ? String(errorData.error.message)
            : '';
        } catch (error) {
          // 错误响应不是 JSON 时忽略详情，下面仍会给用户明确的中文提示
        }
        console.warn('DeepSeek 接口返回错误：', response.status, apiMessage);
        throw new Error(getDeepSeekHttpError(response.status));
      }

      let data;
      try {
        data = await response.json();
      } catch (error) {
        throw new Error('DeepSeek 返回的数据格式异常，请稍后再试。');
      }

      const content = data
        && data.choices
        && data.choices[0]
        && data.choices[0].message
        && data.choices[0].message.content;

      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('识别结果为空，请换一种说法再试。');
      }

      return content;
    } catch (error) {
      // 超时的请求会被 AbortController 中止，统一转换成友好提示
      if (error && error.name === 'AbortError') {
        throw new Error('识别超时，请检查网络后重试。');
      }
      // fetch 在断网、CORS 失败等情况下通常会抛出 TypeError
      if (error instanceof TypeError) {
        throw new Error('网络请求失败，请检查网络连接后重试。');
      }
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  // 从模型返回的文本中取出 JSON；兼容模型偶尔用 Markdown 代码块包裹结果的情况
  function extractAiJson(content) {
    if (typeof content !== 'string') {
      throw new Error('识别结果格式异常，请换一种说法再试。');
    }

    const text = content.trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      return JSON.parse(text);
    } catch (error) {
      // 不是纯 JSON 时，再尝试截取第一个 { 到最后一个 } 之间的部分
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch (innerError) {
          // 仍失败则交给下面统一提示
        }
      }
      throw new Error('DeepSeek 返回的不是有效 JSON，请换一种说法再试。');
    }
  }

  /**
   * 校验并整理 AI 返回的账单。
   * 只接受内置分类与有效金额；分类异常时归入“其他”，备注限制在 30 字以内。
   */
  function normalizeAiBill(content) {
    const raw = extractAiJson(content);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('识别结果格式异常，请换一种说法再试。');
    }

    const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
    let type = '';
    if (rawType === 'expense' || rawType === '支出') {
      type = 'expense';
    } else if (rawType === 'income' || rawType === '收入') {
      type = 'income';
    }
    if (!type) {
      throw new Error('没有识别出是支出还是收入，请换一种说法再试。');
    }

    let parsedAmount = NaN;
    if (typeof raw.amount === 'number') {
      parsedAmount = raw.amount;
    } else if (typeof raw.amount === 'string') {
      // 兼容模型返回“¥15.00”“15元”等写法
      parsedAmount = Number(raw.amount.replace(/[,，\s¥￥元]/g, ''));
    }
    const amount = roundMoney(parsedAmount);
    if (!Number.isFinite(parsedAmount) || amount <= 0 || amount > MAX_AMOUNT) {
      throw new Error('没有识别出有效金额，请换一种说法再试。');
    }

    const allowedNames = CATEGORY_GROUPS[type].map((item) => item.name);
    const rawCategory = typeof raw.category === 'string' ? raw.category.trim() : '';
    const category = allowedNames.includes(rawCategory)
      ? rawCategory
      : allowedNames.find((name) => rawCategory.includes(name)) || '其他';

    let rawRemark = '';
    if (typeof raw.remark === 'string') {
      rawRemark = raw.remark;
    } else if (typeof raw.note === 'string') {
      rawRemark = raw.note;
    }
    const remark = rawRemark.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX_LENGTH);

    return { type, category, amount, remark };
  }

  // 把识别结果填入原有记账表单：切换收支、选中分类、填入金额与备注
  function applyAiBillToForm(bill) {
    // 1. 自动切换到对应的“支出 / 收入”标签（切换类型时会重建分类按钮）
    setEntryType(bill.type);
    // 2. 在对应分类中选中 AI 返回的分类
    selectCategory(bill.category);
    // 3. 填充金额和备注，同步字数提示并清除之前的金额校验状态
    els.amountInput.value = String(bill.amount);
    clearAmountError();
    els.noteInput.value = bill.remark;
    updateNoteCount();
  }

  /**
   * 点击“识别”按钮（或在输入框按 Enter）的处理流程。
   * 无论请求成功还是失败，finally 中都会恢复按钮，保证还可以手动记账。
   */
  async function handleAiRecognize() {
    if (state.aiLoading) {
      return;
    }

    const sentence = els.aiInput.value.trim();
    if (!sentence) {
      setAiStatus('请先输入一句话，例如：今天午饭花了15元。', 'error');
      els.aiInput.focus();
      return;
    }

    if (!DEEPSEEK_API_KEY.trim()) {
      setAiStatus('还没有配置 API Key，请先在 app.js 顶部的 DEEPSEEK_API_KEY 中填写。', 'error');
      return;
    }

    setAiLoading(true);
    setAiStatus('正在识别，请稍候…', 'loading');

    try {
      const content = await requestAiBill(sentence);
      const bill = normalizeAiBill(content);
      applyAiBillToForm(bill);
      setAiStatus('识别完成，已自动填入下方表单，请核对后点击保存。', 'success');
    } catch (error) {
      console.warn('AI 智能记账失败：', error);
      setAiStatus(error && error.message ? error.message : '识别失败，请稍后重试。', 'error');
    } finally {
      setAiLoading(false);
    }
  }

  // 用户重新编辑自然语言输入时，收起上一次的识别结果提示（请求中除外）
  function handleAiInput() {
    if (!state.aiLoading) {
      setAiStatus('');
    }
  }

  // 在自然语言输入框中按 Enter 直接触发识别；输入法组词时的 Enter 不触发
  function handleAiInputKeydown(event) {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      handleAiRecognize();
    }
  }

  /* ---------- 08. 账单删除与撤销 ---------- */

  // 删除一条账单：先从内存移除并写入 localStorage，失败时回滚
  function deleteBill(id) {
    const target = state.bills.find((bill) => bill.id === id);
    if (!target) {
      return;
    }

    const previousBills = state.bills;
    state.bills = state.bills.filter((bill) => bill.id !== id);

    if (!persistBills()) {
      state.bills = previousBills;
      showToast('删除失败，请检查浏览器存储权限', { tone: 'error', duration: 3500 });
      return;
    }

    // 记下被删的账单，点“撤销”时可以原样恢复
    state.lastDeleted = target;
    renderAll();

    showToast('账单已删除', {
      tone: 'success',
      duration: 5000,
      actionLabel: '撤销',
      onAction: undoLastDeletedBill
    });
  }

  // 撤销最近一次删除：把账单放回数组、重新排序并写回 localStorage
  function undoLastDeletedBill() {
    if (!state.lastDeleted) {
      return;
    }

    const restoredBill = state.lastDeleted;
    state.lastDeleted = null;

    const previousBills = state.bills;
    state.bills = sortBills([...state.bills, restoredBill]);

    if (!persistBills()) {
      state.bills = previousBills;
      showToast('撤销失败，请稍后再试', { tone: 'error', duration: 3000 });
      return;
    }

    renderAll();
    showToast('已恢复这条账单', { duration: 2200 });
  }

  // 事件委托：账单列表里的删除按钮都是动态生成的，统一在父容器上监听点击
  function handleBillListClick(event) {
    const button = event.target.closest('button[data-action="delete"]');
    if (!button || !els.billList.contains(button)) {
      return;
    }
    deleteBill(button.dataset.id);
  }

  /* ---------- 09. 页面切换、轻提示与初始化 ---------- */

  /**
   * 切换底部导航对应的页面。
   * 同时更新页面显示状态、导航高亮、aria-current 与地址栏 hash，方便刷新后停留原页面。
   * 每次从其他标签页切回“记账”页时，把记账日期重置为当天。
   */
  function switchTab(tab, options = {}) {
    const previousTab = state.activeTab;
    const nextTab = VALID_TABS.includes(tab) ? tab : 'add';
    state.activeTab = nextTab;

    els.pages.forEach((page) => {
      const isActive = page.dataset.page === nextTab;
      page.hidden = !isActive;
      page.classList.toggle('is-active', isActive);
    });

    els.navButtons.forEach((button) => {
      const isActive = button.dataset.tab === nextTab;
      button.classList.toggle('is-active', isActive);
      if (isActive) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });

    if (options.updateHash !== false) {
      const targetHash = `#${nextTab}`;
      if (window.location.hash !== targetHash) {
        try {
          // replaceState 不会新增浏览器历史记录，同时不会触发 hashchange
          window.history.replaceState(null, '', targetHash);
        } catch (error) {
          // 个别浏览器在直接打开本地文件时限制 replaceState，退回普通 hash 赋值
          window.location.hash = nextTab;
        }
      }
    }

    // 切回记账页时重置日期；在本页内选好的日期仅对本次连续录入有效
    if (nextTab === 'add' && previousTab !== 'add') {
      fillTodayDate();
    }

    // 每次切页都基于当前日期重新计算月汇总，避免跨月后仍显示旧月份
    renderAll();
    window.scrollTo(0, 0);

    if (nextTab === 'stats') {
      ensureCharts();
      scheduleChartResize();
    }
  }

  // 从地址栏 hash 读取当前页面；没有或非法时回到“记账”页
  function getTabFromHash() {
    const tab = window.location.hash.replace('#', '');
    return VALID_TABS.includes(tab) ? tab : 'add';
  }

  /**
   * 全局轻提示：
   * - 普通提示：保存成功、已恢复等信息，2~3 秒后自动消失；
   * - 带按钮提示：例如删除后的“撤销”，右侧会出现可点击按钮。
   */
  function showToast(message, options = {}) {
    const {
      tone = 'success',
      actionLabel = '',
      onAction = null,
      duration = 2600
    } = options;

    window.clearTimeout(state.toastTimer);

    els.toastMessage.textContent = message;
    els.toast.dataset.tone = tone;
    els.toastIcon.innerHTML = tone === 'error' ? ICONS.alert : ICONS.check;

    state.toastAction = typeof onAction === 'function' ? onAction : null;

    if (state.toastAction && actionLabel) {
      els.toastAction.hidden = false;
      els.toastAction.textContent = actionLabel;
    } else {
      els.toastAction.hidden = true;
      els.toastAction.textContent = '';
    }

    els.toast.classList.add('is-visible');
    state.toastTimer = window.setTimeout(hideToast, duration);
  }

  // 隐藏轻提示并清理定时器与回调
  function hideToast() {
    window.clearTimeout(state.toastTimer);
    state.toastTimer = 0;
    state.toastAction = null;
    els.toastAction.hidden = true;
    els.toast.classList.remove('is-visible');
  }

  // 监听浏览器标签页之间的数据同步：另一个标签修改了 billList，本页也立即更新
  function handleStorageChange(event) {
    if (event.key !== STORAGE_KEY && event.key !== null) {
      return;
    }

    state.bills = loadBillsFromStorage();
    state.lastDeleted = null;
    renderAll();

    if (state.activeTab === 'stats' && state.chartLibReady) {
      scheduleChartResize();
    }
  }

  // 页面重新回到前台时刷新日期与数据（例如过了零点，或从其他标签页返回）
  function handleVisibilityChange() {
    if (document.hidden) {
      return;
    }

    updateHeaderDate();
    renderAll();

    if (state.activeTab === 'stats' && state.chartLibReady) {
      scheduleChartResize();
    }
  }

  // 地址栏 hash 改变时切换到对应页面（支持浏览器的后退 / 前进）
  function handleHashChange() {
    const tab = getTabFromHash();
    if (tab !== state.activeTab) {
      switchTab(tab, { updateHash: true });
    }
  }

  // 窗口尺寸变化时，让 ECharts 重新计算画布大小
  function handleWindowResize() {
    if (state.activeTab === 'stats' && state.charts.expense) {
      scheduleChartResize();
    }
  }

  /**
   * 绑定所有交互事件。
   * 分类与账单列表使用事件委托，因此动态增删的按钮也能正常响应。
   */
  function bindEvents() {
    // 记账页：支出 / 收入切换
    els.typeButtons.forEach((button) => {
      button.addEventListener('click', () => setEntryType(button.dataset.type));
    });

    // 记账页：分类选择（鼠标 / 触摸点击，以及键盘方向键）
    els.categoryGrid.addEventListener('click', (event) => {
      const button = event.target.closest('.category-btn');
      if (button) {
        selectCategory(button.dataset.category);
      }
    });
    els.categoryGrid.addEventListener('keydown', handleCategoryKeys);

    // 记账页：AI 智能记账输入、回车识别与“识别”按钮
    els.aiInput.addEventListener('input', handleAiInput);
    els.aiInput.addEventListener('keydown', handleAiInputKeydown);
    els.aiRecognizeBtn.addEventListener('click', handleAiRecognize);

    // 记账页：金额、备注与表单提交
    els.amountInput.addEventListener('input', handleAmountInput);
    els.amountBox.addEventListener('animationend', () => els.amountBox.classList.remove('shake'));
    els.noteInput.addEventListener('input', updateNoteCount);
    els.billForm.addEventListener('submit', handleSubmit);
    // 点击日期输入框、标签或整行，都会弹出浏览器原生日历
    els.dateRow.addEventListener('click', openDatePicker);

    // 底部导航
    els.navButtons.forEach((button) => {
      button.addEventListener('click', () => switchTab(button.dataset.tab));
    });

    // 账单页：日期筛选、删除按钮（事件委托）与空状态里的“去记一笔”
    els.billDateFilterButton.addEventListener('click', openBillDateFilterPicker);
    els.billDateFilterInput.addEventListener('change', handleBillDateFilterChange);
    els.billDateFilterAll.addEventListener('click', () => applyBillDateFilter(''));
    els.billList.addEventListener('click', handleBillListClick);
    els.emptyAddBtn.addEventListener('click', () => {
      switchTab('add');
      window.setTimeout(() => {
        if (state.activeTab === 'add') {
          els.amountInput.focus({ preventScroll: true });
        }
      }, 180);
    });

    // 轻提示里的“撤销”按钮
    els.toastAction.addEventListener('click', () => {
      const action = state.toastAction;
      hideToast();
      if (action) {
        action();
      }
    });

    // 浏览器事件
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('storage', handleStorageChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // 页面初始化：缓存元素、绑定事件、设置默认值、读取本地数据并显示对应页面
  function init() {
    cacheElements();
    bindEvents();

    // 顶部日期与表单默认日期均取本地“今天”
    updateHeaderDate();
    fillTodayDate();
    updateNoteCount();

    // 账单筛选状态不持久化：首次打开或刷新页面后一律恢复为“全部账单”
    state.billFilterDate = '';

    // 生成默认的支出分类（餐饮、交通、购物、娱乐、其他）
    els.billForm.dataset.type = state.currentType;
    renderCategories();

    // 关键数据来源：localStorage 的 billList；没有数据时为空数组
    state.bills = loadBillsFromStorage();

    // 根据地址栏 hash 打开对应页面；没有 hash 时默认进入“记账”
    switchTab(getTabFromHash());
  }

  // 脚本使用 defer 加载，此时 DOM 已解析完成；若仍处于 loading，则等待 DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
