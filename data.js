'use strict';

/* =====================================================================
 * 维修工单 —— data.js（数据层，所有页面共用）
 * 1. 常量与工具函数（唯一ID、日期、金额、手机号）
 * 2. localStorage 通用读写
 * 3. 数据结构：Customer / WorkOrder 及增删改查
 * 4. 示例数据
 * 5. DOM 小工具与提示（$ / $$ / showToast）
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * 1. 常量与工具函数
 * ------------------------------------------------------------------- */

const STORAGE_KEYS = {
  customers: 'repairapp.customers',
  workOrders: 'repairapp.workOrders',
  meta: 'repairapp.meta'
};

const STATUS = {
  PENDING: 'pending',
  PROCESSING: 'processing',
  COMPLETED: 'completed'
};

const STATUS_TEXT = {
  pending: '待上门',
  processing: '进行中',
  completed: '已完成'
};

const SERVICE_TYPES = ['水电', '家电', '管道', '空调', '其他'];

/** 生成唯一ID：前缀 + 时间戳(36进制) + 随机串，例如 c_lq3x9k2a_f8d2k1 */
function generateId(prefix = '') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return (prefix ? prefix + '_' : '') + time + '_' + rand;
}

/** 金额保留两位小数，避免浮点误差 */
function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatMoney(n) {
  const v = round2(n);
  return '¥' + (Number.isInteger(v) ? v : v.toFixed(2));
}

/** Date -> 'YYYY-MM-DDTHH:mm'（本地时间，可直接用于 <input type="datetime-local">） */
function toLocalInputValue(date) {
  const d = date instanceof Date ? date : new Date(date);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth() === b.getMonth() &&
         a.getDate() === b.getDate();
}

/**
 * 预约时间的显示：今天 14:30 / 明天 09:00 / 昨天 10:00 / 12月20日 周日 09:00
 * 没有预约时间时返回 ''
 */
function formatAppointment(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())}`;

  const now = new Date();
  const dayMs = 86400000;
  if (isSameDay(d, now)) return `今天 ${time}`;
  if (isSameDay(d, new Date(now.getTime() + dayMs))) return `明天 ${time}`;
  if (isSameDay(d, new Date(now.getTime() - dayMs))) return `昨天 ${time}`;

  const week = '日一二三四五六'[d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 周${week} ${time}`;
}

/** 11位手机号显示为 138 0013 8001，其他格式原样返回 */
function formatPhone(phone) {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (/^\d{11}$/.test(raw) || (digits.length === 11 && digits === raw.replace(/\s|-/g, ''))) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`;
  }
  return raw;
}

/** 防止 XSS：所有用户输入渲染到 HTML 前都要转义 */
function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* ---------------------------------------------------------------------
 * 2. localStorage 通用读写
 * ------------------------------------------------------------------- */

const Storage = {
  /** 读取并解析 JSON；key 不存在或数据损坏时返回 fallback */
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (err) {
      console.warn('读取本地数据失败：', key, err);
      return fallback;
    }
  },

  /** 序列化并保存；成功返回 true。空间不足（照片太多）时返回 false */
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.error('保存本地数据失败：', key, err);
      showToast('保存失败，可能是存储空间已满');
      return false;
    }
  },

  remove(key) {
    try { localStorage.removeItem(key); } catch (err) { /* 忽略 */ }
  }
};

/* ---------------------------------------------------------------------
 * 3. 数据结构与增删改查
 * ------------------------------------------------------------------- */

/**
 * 客户 Customer
 * { id, name, phone, address, createdAt, remark }
 */
function createCustomer(data = {}) {
  return {
    id: data.id || generateId('c'),
    name: String(data.name || '').trim(),
    phone: String(data.phone || '').trim(),
    address: String(data.address || '').trim(),
    createdAt: data.createdAt || new Date().toISOString(),
    remark: String(data.remark || '').trim()
  };
}

/** 规范化单个收费项目，并计算小计 */
function normalizeItem(item = {}) {
  const price = round2(item.price);
  const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  return {
    name: String(item.name || '').trim(),
    price,
    quantity,
    subtotal: round2(price * quantity)
  };
}

function calcTotal(items) {
  return round2((items || []).reduce((sum, it) => sum + (Number(it.subtotal) || 0), 0));
}

/**
 * 工单 WorkOrder
 * {
 *   id, customerId, customerName, customerPhone, address,
 *   appointmentTime, serviceType,
 *   items: [{ name, price, quantity, subtotal }],
 *   totalAmount, status,
 *   photosBefore, photosAfter,      // 图片 dataURL 数组（后续做拍照时使用）
 *   repairNote, createdAt, completedAt, paid
 * }
 * 传入 customer 对象时，会自动带出客户姓名 / 电话 / 地址。
 */
function createWorkOrder(data = {}) {
  const customer = data.customer || {};
  const items = (data.items || []).map(normalizeItem);
  const status = Object.values(STATUS).includes(data.status) ? data.status : STATUS.PENDING;

  return {
    id: data.id || generateId('w'),
    customerId: data.customerId || customer.id || '',
    customerName: data.customerName || customer.name || '',
    customerPhone: data.customerPhone || customer.phone || '',
    address: data.address || customer.address || '',
    appointmentTime: data.appointmentTime || '',
    serviceType: data.serviceType || SERVICE_TYPES[0],
    items,
    totalAmount: calcTotal(items),
    status,
    photosBefore: Array.isArray(data.photosBefore) ? data.photosBefore : [],
    photosAfter: Array.isArray(data.photosAfter) ? data.photosAfter : [],
    repairNote: String(data.repairNote || '').trim(),
    createdAt: data.createdAt || new Date().toISOString(),
    completedAt: data.completedAt || (status === STATUS.COMPLETED ? new Date().toISOString() : null),
    paid: Boolean(data.paid)
  };
}

/** 通用集合仓库：封装某个 key 下的数组数据 */
function createStore(key) {
  return {
    getAll() {
      const list = Storage.get(key, []);
      return Array.isArray(list) ? list : [];
    },
    saveAll(list) {
      return Storage.set(key, list);
    },
    getById(id) {
      return this.getAll().find((x) => x.id === id) || null;
    },
    add(item) {
      const list = this.getAll();
      list.push(item);
      return this.saveAll(list) ? item : null;
    },
    update(id, patch) {
      const list = this.getAll();
      const idx = list.findIndex((x) => x.id === id);
      if (idx === -1) return null;
      list[idx] = { ...list[idx], ...patch, id };
      return this.saveAll(list) ? list[idx] : null;
    },
    remove(id) {
      const list = this.getAll();
      const next = list.filter((x) => x.id !== id);
      if (next.length === list.length) return false;
      return this.saveAll(next);
    },
    clear() {
      Storage.remove(key);
    }
  };
}

const CustomerStore = createStore(STORAGE_KEYS.customers);

const WorkOrderStore = (() => {
  const base = createStore(STORAGE_KEYS.workOrders);
  return {
    ...base,
    /** 更新工单时自动重算金额，并维护完成时间 */
    update(id, patch) {
      const old = base.getById(id);
      if (!old) return null;
      const next = { ...patch };

      if (next.items) {
        next.items = next.items.map(normalizeItem);
        next.totalAmount = calcTotal(next.items);
      }
      if (next.status === STATUS.COMPLETED && !old.completedAt) {
        next.completedAt = new Date().toISOString();
      }
      if (next.status && next.status !== STATUS.COMPLETED) {
        next.completedAt = null;
      }
      return base.update(id, next);
    },
    getByCustomer(customerId) {
      return base.getAll().filter((w) => w.customerId === customerId);
    }
  };
})();

/** 未收款：已完成但还没收到钱 */
function isUnpaid(order) {
  return order.status === STATUS.COMPLETED && !order.paid;
}

/* ---------------------------------------------------------------------
 * 4. 示例数据（首次打开自动写入，方便测试）
 * ------------------------------------------------------------------- */

function seedSampleData() {
  const now = new Date();
  const at = (dayOffset, hour, minute = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, minute, 0, 0);
    return toLocalInputValue(d);
  };
  const daysAgoISO = (n) => new Date(now.getTime() - n * 86400000).toISOString();

  const customers = [
    createCustomer({ name: '张阿姨', phone: '13800138001', address: '阳光花园 3栋 1202', remark: '下午在家，先电话联系', createdAt: daysAgoISO(30) }),
    createCustomer({ name: '李先生', phone: '13900139002', address: '幸福里小区 6栋 301', remark: '', createdAt: daysAgoISO(20) }),
    createCustomer({ name: '王女士', phone: '13700137003', address: '和平路 88号 2楼', remark: '养了狗，进门注意', createdAt: daysAgoISO(12) }),
    createCustomer({ name: '陈老板', phone: '13600136004', address: '商业街 15号 小吃店', remark: '店面，晚上9点后方便', createdAt: daysAgoISO(5) })
  ];
  const [zhang, li, wang, chen] = customers;

  const orders = [
    createWorkOrder({
      customer: zhang, serviceType: '家电', appointmentTime: at(0, 14, 30),
      status: STATUS.PENDING, createdAt: daysAgoISO(1),
      repairNote: '脱水时异响，疑似轴承问题',
      items: [{ name: '上门检测费', price: 50, quantity: 1 }]
    }),
    createWorkOrder({
      customer: li, serviceType: '管道', appointmentTime: at(0, 10, 0),
      status: STATUS.PROCESSING, createdAt: daysAgoISO(1),
      repairNote: '厨房水管接头漏水',
      items: [
        { name: '人工费', price: 80, quantity: 1 },
        { name: '水管接头', price: 15, quantity: 2 }
      ]
    }),
    createWorkOrder({
      customer: wang, serviceType: '空调', appointmentTime: at(-3, 15, 0),
      status: STATUS.COMPLETED, paid: false, createdAt: daysAgoISO(4),
      completedAt: daysAgoISO(3),
      repairNote: '空调不制冷，已补充氟利昂',
      items: [
        { name: '上门检测费', price: 50, quantity: 1 },
        { name: '加氟', price: 200, quantity: 1 }
      ]
    }),
    createWorkOrder({
      customer: li, serviceType: '水电', appointmentTime: at(-1, 16, 0),
      status: STATUS.COMPLETED, paid: false, createdAt: daysAgoISO(2),
      completedAt: daysAgoISO(1),
      repairNote: '客厅灯不亮，更换开关',
      items: [
        { name: '人工费', price: 60, quantity: 1 },
        { name: '开关面板', price: 18, quantity: 1 }
      ]
    }),
    createWorkOrder({
      customer: chen, serviceType: '水电', appointmentTime: at(-6, 21, 30),
      status: STATUS.COMPLETED, paid: true, createdAt: daysAgoISO(7),
      completedAt: daysAgoISO(6),
      repairNote: '后厨插座短路，已更换插座和线路',
      items: [
        { name: '人工费', price: 120, quantity: 1 },
        { name: '插座', price: 25, quantity: 3 },
        { name: '电线', price: 6, quantity: 10 }
      ]
    }),
    createWorkOrder({
      customer: zhang, serviceType: '家电', appointmentTime: at(1, 9, 0),
      status: STATUS.PENDING, createdAt: daysAgoISO(0),
      repairNote: '热水器不出热水',
      items: []
    })
  ];

  CustomerStore.saveAll(customers);
  WorkOrderStore.saveAll(orders);
  Storage.set(STORAGE_KEYS.meta, { seeded: true, seededAt: new Date().toISOString() });
}

/** 首次使用时写入示例数据；用户清空后不会再自动写入 */
function initData() {
  const meta = Storage.get(STORAGE_KEYS.meta, null);
  if (!meta) seedSampleData();
}

/* ---------------------------------------------------------------------
 * 5. DOM 小工具与提示（所有页面共用）
 * ------------------------------------------------------------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

/* ---------------------------------------------------------------------
 * 6. 详情页 / 完工记录 / 报价单 共用的工具
 * ------------------------------------------------------------------- */

/** 照片限制：每组最多几张、压缩后最长边、JPEG 质量（localStorage 总共只有约 5MB，要省着用） */
const PHOTO_LIMIT = { perGroup: 4, maxEdge: 800, quality: 0.6 };

/** 浏览器 localStorage 通常上限约 500 万字符 */
const STORAGE_LIMIT_CHARS = 5000000;

/** 当前 localStorage 已用的字符数（key + value） */
function storageUsedChars() {
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      total += key.length + (localStorage.getItem(key) || '').length;
    }
  } catch (err) { /* 忽略 */ }
  return total;
}

const PROFILE_KEY = 'repairapp.profile';

/** 师傅自己的名称、电话（显示在报价单上）和收款码图片 */
function getProfile() {
  const p = Storage.get(PROFILE_KEY, null) || {};
  const qr = p.payQr || {};
  return {
    name: p.name || '',
    phone: p.phone || '',
    payQr: { wechat: qr.wechat || '', alipay: qr.alipay || '' }
  };
}

/** 保存资料：只更新传进来的字段，其余（比如收款码）保持不变 */
function saveProfile(patch) {
  const cur = getProfile();
  const next = {
    name: 'name' in patch ? String(patch.name || '').trim() : cur.name,
    phone: 'phone' in patch ? String(patch.phone || '').trim() : cur.phone,
    payQr: 'payQr' in patch ? Object.assign({ wechat: '', alipay: '' }, patch.payQr) : cur.payQr
  };
  return Storage.set(PROFILE_KEY, next);
}

/** 工单号：取 id 末尾 6 位，口头报给客户也方便 */
function orderNo(order) {
  return String((order && order.id) || '').slice(-6).toUpperCase();
}

/** 2026年12月20日 周日 09:30；没有值时返回 '' */
function formatFull(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 2026-12-13 */
function formatDateOnly(value) {
  const d = new Date(value);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ---------------------------------------------------------------------
 * 7. 客户管理 / 未收款 共用的工具
 * ------------------------------------------------------------------- */

/** 欠款超过几天算“逾期” */
const OVERDUE_DAYS = 7;

/** 所有未收款工单（已完成但还没收到钱） */
function getUnpaidOrders() {
  return WorkOrderStore.getAll().filter(isUnpaid);
}

/** 从某个时间到今天隔了几个日历日（今天为 0） */
function daysSince(value) {
  const d = new Date(value);
  if (isNaN(d)) return 0;
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date();
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((to - from) / 86400000));
}

const EMPTY_CUSTOMER_STATS = Object.freeze({
  count: 0, unpaidCount: 0, unpaidAmount: 0, receivedAmount: 0, lastAt: 0
});

/**
 * 一次遍历算出每个客户的工单统计：
 * { [customerId]: { count 工单数, unpaidCount 未收款笔数, unpaidAmount 未收款金额,
 *                   receivedAmount 已完成且已收款金额, lastAt 最近一单的时间戳 } }
 */
function buildCustomerStats() {
  const stats = {};
  WorkOrderStore.getAll().forEach((o) => {
    const s = stats[o.customerId] || (stats[o.customerId] = { ...EMPTY_CUSTOMER_STATS });
    s.count++;
    if (isUnpaid(o)) {
      s.unpaidCount++;
      s.unpaidAmount = round2(s.unpaidAmount + o.totalAmount);
    } else if (o.status === STATUS.COMPLETED) {
      s.receivedAmount = round2(s.receivedAmount + o.totalAmount);
    }
    const t = new Date(o.appointmentTime || o.createdAt).getTime();
    if (t > s.lastAt) s.lastAt = t;
  });
  return stats;
}

/** 复制文字到剪贴板：优先用现代接口，不行再降级 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) { /* 降级到 execCommand */ }

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { /* 忽略 */ }
  ta.remove();
  return ok;
}

/** 复制电话号码（只保留数字，方便直接粘贴到拨号盘） */
async function copyPhone(phone) {
  const num = String(phone || '').replace(/[^\d+]/g, '');
  if (!num) { showToast('没有电话号码'); return; }
  const ok = await copyText(num);
  showToast(ok ? `已复制电话 ${formatPhone(num)}` : '复制失败，请手动记下号码');
}

// 方便在浏览器控制台调试：RepairApp.WorkOrderStore.getAll()
window.RepairApp = {
  generateId, Storage, CustomerStore, WorkOrderStore,
  createCustomer, createWorkOrder, seedSampleData, STATUS
};
