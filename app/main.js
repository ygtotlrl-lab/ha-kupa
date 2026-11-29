// app/main.js — העלייה, מפת הפעולות והניווט
import { MSG_DELETE, MSG_SAVED_LOCAL, appConfigure, getDeviceId, readNum, uniqHas,
         netTimeout } from '../core/util.js';
import { eraKeys, idEq, newClientId, pendAlertDismiss, pendCount, runSave, sbWatch } from '../core/sync.js';

import { lsOpen } from '../core/storage.js';
import { MIRROR, mirrorKey, mirrorTables } from '../core/mirror.js';
import { logAwait } from '../core/backup.js';
import { bootRun } from '../core/boot-run.js';
import { GAUTH_ACTIONS, gauthClientOpts, gauthGate, gauthHeaders, gauthUser } from '../core/gauth.js';
import { actWire, ask, closeAsk, closeModal, comboFocus, comboInput, comboMore, comboPick, dragCancel,
         dragDown, dragMove, dragUp, esc, lookupList, lookupSeed, methodPick, modalDismiss, openModal,
         shellBare, swApply, swHideUpdate, toast, uiNoDialog } from '../core/ui.js';
import { hebYearLabelFull } from '../core/hebrew.js';
import { CAT_LIST, EPS, KV_TABLE, METHOD_DEFAULT, MSG_ADD_INCOME,
         MSG_ADD_TZEDAKAH, MSG_EDIT, MSG_NEED_AMOUNT, MSG_NEED_DESC, MSG_NEED_LABEL,
         MSG_ORDER_NEW, MSG_ORDER_STOP, MSG_ORDER_STOPPED, MSG_ORDER_STOP_Q, MSG_PLEDGE_EDIT, MSG_WAY_DUP, MSG_WAY_NEW, PUSH_TABLES,
         SRC_DEFAULT, SUPABASE_ANON_KEY, SUPABASE_URL, TABLES,
         TABS, TAB_FAB_AT } from './constants.js';
import { S, shell, view } from './state.js';
import { icon } from './icons.js';
import { assetIcon,
         kLive, kPendKey, kPendKeyOf, kQ, kStripRows, kSyncNow,
         kSyncPull, kTableMeta, localPut, lookupRows, monthByKey, nextMonthOf,
         nowMonthKey, orderById, pledgeOfYear, prevMonthOf, pushSoon,
         soEnsureThroughNow } from './domain.js';
import { archiveScreenHTML } from './screens/archive.js';
import { statsScreenHTML } from './screens/stats.js';
import { doneScreenHTML } from './screens/done.js';
import { DATEPAIR_ACTIONS, datePairHTML } from '../core/datepair.js';
import { deductAmount, deductChkHTML, entryById, entryDelete, entryUndo, flowCollect, flowOpen, flowStart, flowSteps,
         flowValid, monthScreenHTML } from './screens/month.js';
import { lookupById, lookupFootHTML, lookupFormHTML, orderFormHTML, orderNewVersion, orderStop,
         orderRead, orderValid, settingsScreenHTML } from './screens/settings.js';
import { coinDown, coinMove, coinUp, coinWire, slideScreenHTML } from './screens/slide.js';

// ── החיווט ──
// החיווט נמסר בשומרי קריאה — ה-CFG מוגדרים בהמשך, והשומר קורא אותם בזמן הקריאה ולא בזמן המסירה.
appConfigure({
  get BK_CFG() { return BK_CFG; },
  get DEV_CFG() { return DEV_CFG; },
  get DOM_ACTIONS() { return DOM_ACTIONS; },
  get GAUTH_CFG() { return GAUTH_CFG; },
  get NOTIFY_CFG() { return NOTIFY_CFG; },
  get ERA_CFG() { return ERA_CFG; },
  get LOOKUP_CFG() { return LOOKUP_CFG; },
  get LS_CFG() { return LS_CFG; },
  get MIRROR_CFG() { return MIRROR_CFG; },
  get PEND_CFG() { return PEND_CFG; },
  get PL_CFG() { return PL_CFG; },
  get PUSH_CFG() { return PUSH_CFG; },
  get RTY_CFG() { return RTY_CFG; },
  get saveRefresh() { return saveRefresh; }
});

// הכניסה עם Google (core/gauth.js) — הלקוח של האפליקציה; וההתראות (core/push.js) — המשתמש מזוהה מול השער באסימון הסשן
var GAUTH_CFG = {
  sb: function () { return S.sb; },
  // כרטיס החשבון — בצורת שאר הכרטיסים של המסך
  card: function (title, inner) { return '<div class="card ga-card"><h2>' + esc(title) + '</h2>' + inner + '</div>'; }
};
var NOTIFY_CFG = {
  auth: async function () { return { headers: await gauthHeaders() }; },
  user: function () { return gauthUser(); }
};

// הרשימות לסידור — השורות והכתיבה של הקופה, והזריעה והסידור בליבה.
var LOOKUP_CFG = {
  rows:   function (kind) { return lookupRows(kind); },
  put:    function (row) { localPut('k_lookups', row); },
  after:  function () { pushSoon(); },
  render: function () { shell.kRender(); }
};

var MIRROR_CFG = {
  prefix: self.APP.prefix + 'mirror_',
  tables: function () { return TABLES.map(function (m) { return m.t; }); },
  // ריק ומוצהר — שדה חסר נקרא «לא נשאל», וריק נקרא «נמדד ואין».
  noPush: [],
  empty:  function () { return []; },
  clean:  function (t, rows) { return kStripRows(t, rows); },
  fail:   function (where, e) { console.error('[mirror] ' + where, e); },
};

var LS_CFG = {
  cachePrefix: self.APP.id + '-',
  logKey: 'k_ls_log',
  dismissKey: 'k_sw_dismissed',
  // מפתח שאינו במרשם נמחק בעלייה.
  keys: function () {
    return [LS_CFG.logKey, LS_CFG.dismissKey, DEV_CFG.key, PEND_CFG.key,
            BK_CFG.flagKey, BK_CFG.logQueueKey]
      .concat(eraKeys(), mirrorTables().map(mirrorKey));
  }
};

var DEV_CFG = { key: 'k_device_id' };

var BK_CFG = {
  client: function () { return S.sb; },
  flagKey: 'k_last_backup',
  logQueueKey: 'k_log_queue',
  prefix: '',
  device: function () { try { return getDeviceId(); } catch (e) { return null; } },
  // אין כניסה ולכן אין שם משתמש — המכשיר הוא הזהות היחידה, ושדה מומצא היה עדות שאיש לא מסר.
  user: function () { return null; },
  secrets: [],
  // המקורות — הטבלאות שהאפליקציה דוחפת (PUSH_TABLES), ולא רשימה שמוקלדת שנית: טבלה שנוספה לסנכרון נכנסת לגיבוי מעצמה.
  sources: function () {
    return PUSH_TABLES.map(function (t) { return { name: t, order: t === KV_TABLE ? 'key' : 'client_id', ts: 'updated_at' }; });
  }
};

var PEND_CFG = {
  key: 'k_pending',
  // סימון שקידומתו אינה כאן יורד בעלייה — אין לו כותב ואין שורה שתידחף ותוריד אותו.
  marks: function () { return PUSH_TABLES.map(function (t) { return kPendKeyOf(t, ''); }); },
  redraw: function () { try { kRender(); } catch (e) { } }
};

var RTY_CFG = {
  flush:   function () { return kSyncNow(); },
  pending: function () { try { return pendCount() > 0; } catch (e) { return false; } },
};

var PL_CFG = {
  every:  3000,
  // אין כניסה — הבדיקה המחזורית פעילה כל עוד הלשונית גלויה, ותנאי של משתמש מחובר לא היה מתקיים כאן לעולם.
  active: function () { return document.visibilityState !== 'hidden'; },
  seen:   function () { return S._kSeenTs; },
  note:   function (ts) { S._kSeenTs = ts; },
  ok:     function () { S._lastSeenOk = Date.now(); },
  pull:   function () { return kSyncNow(); },
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
};

// עמודות שירדו מהמסד — התוקף העברי של הוראת הקבע עבר לחודשים לועזיים (valid_from_month · valid_to_month).
var DROPPED_COLS = { k_standing_orders: ['valid_from_heb_month', 'valid_to_heb_month'] };

var PUSH_CFG = {
  tables: PUSH_TABLES,
  chunk:  500,
  delay:  400,
  rows:   function (t) { return MIRROR[t] || []; },
  key:    function (t, row) { return kPendKey(t, row); },
  send:   function (t, rows) {
    var m = kTableMeta(t), drop = DROPPED_COLS[t];
    // עמודה שירדה מהמסד עדיין יושבת ברשומות שבמראה המקומית — נשמטת כאן, אחרת הדחיפה כולה נכשלת על «עמודה לא קיימת».
    if (drop) rows = rows.map(function (r) { var o = Object.assign({}, r); drop.forEach(function (c) { delete o[c]; }); return o; });
    return netTimeout(S.sb.from(t).upsert(rows, { onConflict: m.key }));
  },
  run:    function () { kSyncNow(); },
};

var ERA_CFG = {
  prefix: self.APP.prefix,
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
  refresh: function () { return kSyncNow(); },
  log:    function (action, entries) { return logAwait(action, entries); }
};

function saveRefresh() { kRender(); }

document.title = self.APP.name;

// ── הסרגל ──
// הפלוס — באמצע הסרגל (TAB_FAB_AT), עיגול שעולה מעליו; רישום חדש מכל לשונית, והתנועה בתאריך של היום
// במחשב (מ-1200px) הסרגל בראש המסך: שם האפליקציה · הלשוניות · «הוספה»; בטלפון ובטאבלט — בתחתית, והפלוס באמצעו
function tabbarHTML() {
  return '<div class="in"><span class="tb-brand">' + esc(self.APP.name) + '</span><div class="tb-tabs">' + TABS.map(function (t, i) {
    return (i === TAB_FAB_AT ? '<span class="tab-fab-slot"><button class="tab-fab" data-act="add-open" aria-label="רישום חדש">' + icon('plus') + '</button></span>' : '') +
           '<button class="tab-btn' + (view.screen === t.k ? ' on' : '') +
           '" data-act="tab-go" data-id="' + esc(t.k) + '">' +
           '<span class="ti">' + icon(t.ic) + '</span><span class="tl">' + esc(t.lab) + '</span></button>';
  }).join('') + '</div><button class="tb-add" data-act="add-open">' + icon('plus') + 'הוספה</button></div>';
}

// ── הרינדור ──
function kRender() {
  var root = kQ('#view');
  if (!root) { uiNoDialog('kRender', 'view'); return; }
  var tb = kQ('#tabbar');
  // מסך החודש רחב במחשב (שלוש עמודות); שאר המסכים בעמודה
  root.classList.toggle('wide', view.screen === 'month');
  if (view.screen === 'month') root.innerHTML = monthScreenHTML();
  else if (view.screen === 'slide') root.innerHTML = slideScreenHTML();
  else if (view.screen === 'done') root.innerHTML = doneScreenHTML();
  else if (view.screen === 'archive') root.innerHTML = archiveScreenHTML();
  else if (view.screen === 'stats') root.innerHTML = statsScreenHTML();
  else if (view.screen === 'settings') root.innerHTML = settingsScreenHTML();
  // אין סרגל בזרימה — ניווט באמצעה מאבד את הטיוטה.
  var onTab = TABS.some(function (t) { return t.k === view.screen; });
  if (tb) {
    tb.classList.toggle('hidden', !onTab);
    tb.innerHTML = tabbarHTML();
  }
  if (view.screen === 'slide') coinWire();
  shellBare(false);
}

// ערך שירד מהרשימה בהגדרות נשאר אפשרות בעורך, ותנועה בלי ערך מקבלת אפשרות ריקה —
// בלעדיהם הבחירה הראשונה הייתה נבחרת, והשמירה דורסת את הקיים בשקט.
function entrySelectHTML(id, label, list, cur) {
  var opts = list.indexOf(cur || '') < 0 ? [cur || ''].concat(list) : list;
  return '<div class="fld"><label for="' + id + '">' + esc(label) + '</label><select id="' + id + '">' +
    opts.map(function (x) {
      return '<option value="' + esc(x) + '"' + (x === cur ? ' selected' : '') + '>' +
             esc(x) + '</option>';
    }).join('') + '</select></div>';
}

// ── מפת הפעולות ──
// מטפל שממתין לכתיבה מחזיר את ההבטחה — הניתוב מנטרל את הכפתור עד שהסתיימה.
var DOM_ACTIONS = {
  // הבורר של הפירוט — בלי ציור מחדש: המצב נשמר לציור הבא, והחלקים מוסתרים ב-CSS לפי data-tab
  'det-tab': function (el) {
    view.detTab = el.dataset.id;
    var w = el.closest('.det-wrap'); if (!w) return;
    w.dataset.tab = view.detTab;
    w.querySelectorAll('.det-seg button').forEach(function (b) { var on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  },
  // שני כפתורים מתויגים ולא ask — ask נותן «ביטול» לצד השני, ומי שלוחץ אינו יודע שבחר הכנסה.
  'add-open': function () {
    openModal('', '<div class="pick">' +
      '<button class="pk" data-act="add-income">' +
      '<span class="pi">' + assetIcon('asset-wallet') + '</span>' +
      esc(MSG_ADD_INCOME) + '</button>' +
      '<button class="pk" data-act="add-tzedakah">' +
      '<span class="pi">' + assetIcon('asset-kupa') + '</span>' +
      esc(MSG_ADD_TZEDAKAH) + '</button></div>', '');
  },
  // הדיאלוג אינו נסגר בין הבחירה לשלב הראשון — הוא מתחלף במקומו, ומסך הבית נשאר ברקע.
  'add-income':   function () { flowStart('income'); },
  'add-tzedakah': function () { flowStart('tzedakah'); },
  'month-prev': function () {
    var p = prevMonthOf(view.monthKey);
    if (p) { view.monthKey = p.key; view.screen = 'month'; kRender(); }
  },
  'month-next': function () {
    var nx = nextMonthOf(view.monthKey);
    if (nx) { view.monthKey = nx.key; view.screen = 'month'; kRender(); }
  },
  // «בית» חוזר לחודש של היום — חודש שנפתח מהארכיון אינו הבית.
  'tab-go': function (el) {
    view.screen = el.dataset.id;
    if (view.screen === 'month') view.monthKey = nowMonthKey() || null;
    if (view.screen === 'stats') view.statMonth = null;
    kRender();
  },
  'stat-year': function (el) { if (el.dataset.id) { view.statYear = el.dataset.id; kRender(); } },
  'stat-month': function (el) { if (el.dataset.id) { view.statMonth = el.dataset.id; kRender(); } },
  'arch-month': function (el) {
    var m = monthByKey(el.dataset.id);
    if (m) { view.monthKey = m.key; view.screen = 'month'; kRender(); }
  },
  'flow-next': function () {
    flowCollect();
    var bad = flowValid();
    if (bad) { toast(bad, 4000, 'bad'); return; }
    if (view.step === flowSteps().length - 1) {
      closeModal();
      view.screen = 'slide';
      kRender();
      return;
    }
    view.step++;
    flowOpen();
  },
  // החזרה מהשלב הראשון פותחת את בורר הסוג ולא סוגרת הכול — הדיאלוג מתחלף בשני הכיוונים.
  'flow-back': function () {
    if (view.screen === 'slide') { view.screen = 'month'; kRender(); flowOpen(); return; }
    if (view.step === 0) { view.flow = null; DOM_ACTIONS['add-open'](); return; }
    view.step--;
    flowOpen();
  },
  'flow-pick': function (el) { view.draft[el.dataset.k] = el.dataset.v; flowOpen(); },
  'combo-pick': function (el) { return comboPick(el); },
  'combo-more': function (el) { return comboMore(el); },
  'method-pick': function (el) { methodPick(el); },
  // הרקע ו-Escape עונים «לא», והכפתורים הם המסלול היחיד שעונה «כן».
  'ask-yes': function () { closeAsk(true); },
  'ask-no':  function () { closeAsk(false); },
  'modal-close': function () { modalDismiss(); },
  'ls-alert-close':      function () { var el = document.getElementById('ls-alert'); if (el) el.remove(); },
  'pend-alert-ok':       function () { pendAlertDismiss(); },
  // לחיצה על תנועה פותחת עורך ולא מוחקת — מסלול שמחיקתו היא הלחיצה היחידה מוחק על טעות.
  // העורך מציג כל שדה שהרישום קובע — שדה שאינו בעורך אינו נראה בשום מקום, ותיקונו היה מחיקה ורישום מחדש.
  'entry-menu': function (el) {
    var r = entryById(el.dataset.id);
    if (!r) { uiNoDialog('entry-menu', el.dataset.id); return; }
    openModal(MSG_EDIT + ' · ' + r.description,
      '<div data-ks>' +
      '<div class="fld"><label for="e-amt">סכום</label>' +
      '<input id="e-amt" data-amt type="text" inputmode="decimal" autocomplete="off" value="' +
      esc(Math.abs(+r.amount || 0)) + '"></div>' +
      (r.type === 'income' ? deductChkHTML('e-deduct', +r.amount < 0) : '') +
      '<div class="fld"><label for="e-desc">פירוט</label>' +
      '<input id="e-desc" type="text" autocomplete="off" value="' +
      esc(r.description || '') + '"></div>' +
      datePairHTML('e', r.entry_date) +
      entrySelectHTML('e-method', 'אופן', r.type === 'income'
        ? lookupList('method', METHOD_DEFAULT) : lookupList('source', SRC_DEFAULT), r.method) +
      (r.type === 'income' ? '' : entrySelectHTML('e-cat', 'קטגוריה', CAT_LIST, r.category)) +
      '</div>',
      '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
      '<button class="btn ghost" data-act="entry-del" data-id="' + esc(r.client_id) +
      '">' + esc(MSG_DELETE) + '</button>' +
      '<button class="btn" data-act="entry-save" data-id="' + esc(r.client_id) +
      '" data-ksave>' + icon('save') + 'שמירה</button>');
  },
  'entry-save': function (el) {
    var a = kQ('#e-amt'), ds = kQ('#e-desc'), dt = kQ('#e-date');
    if (!a || !ds || !dt) { uiNoDialog('entry-save', 'e-amt'); return; }
    var r = entryById(el.dataset.id);
    if (!r) { uiNoDialog('entry-save', el.dataset.id); return; }
    var v = readNum(a, null), txt = ds.value.trim(), day = dt.value;
    if (r.type === 'income') v = deductAmount(v, kQ('#e-deduct'));
    if (v === null || (r.type !== 'income' && v <= EPS) || Math.abs(v) <= EPS) {
      toast(MSG_NEED_AMOUNT, 4000, 'warn'); return;
    }
    if (!txt) { toast(MSG_NEED_DESC, 4000, 'warn'); return; }
    var me = kQ('#e-method'), ca = kQ('#e-cat');
    return runSave(function () {
      r.amount = v; r.description = txt;
      if (day) r.entry_date = day;
      if (me) r.method = me.value;
      if (ca) r.category = ca.value;
      r.updated_at = Date.now();
      localPut('k_entries', r);
      pushSoon();
      closeModal();
      kRender();
      return Promise.resolve();
    }, MSG_SAVED_LOCAL);
  },
  'entry-del': function (el) { return entryDelete(el.dataset.id); },
  'entry-undo': function () { entryUndo(); },
  'order-add': function () {
    openModal(MSG_ORDER_NEW, orderFormHTML(null),
      '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
      '<button class="btn" data-act="order-new" data-ksave>' + icon('save') + 'שמירה</button>');
  },
  'order-new': function () {
    var p = orderRead(), bad = orderValid(p);
    if (bad) { toast(bad, 4000, 'bad'); return; }
    return runSave(function () {
      localPut('k_standing_orders', {
        client_id: newClientId(), name: p.name, amount: p.amount,
        day_of_month: p.day_of_month, method: p.method, category: CAT_LIST[0],
        active: true, valid_from_month: p.valid_from_month, valid_to_month: null,
        supersedes_client_id: null, updated_at: Date.now(), deleted: false
      });
      soWriteNow();
      pushSoon();
      closeModal();
      kRender();
      return Promise.resolve();
    }, MSG_SAVED_LOCAL);
  },
  'order-edit': function (el) {
    var o = orderById(el.dataset.id);
    if (!o) { uiNoDialog('order-edit', el.dataset.id); return; }
    openModal(MSG_EDIT + ' · ' + o.name, orderFormHTML(o),
      '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
      '<button class="btn ghost" data-act="order-stop" data-id="' + esc(o.client_id) + '">' +
      esc(MSG_ORDER_STOP) + '</button>' +
      '<button class="btn" data-act="order-save" data-id="' + esc(o.client_id) +
      '" data-ksave>' + icon('save') + 'שמירה</button>');
  },
  'order-stop': function (el) {
    var o = orderById(el.dataset.id);
    if (!o) { uiNoDialog('order-stop', el.dataset.id); return; }
    return ask(MSG_ORDER_STOP + ' · ' + o.name, MSG_ORDER_STOP_Q, MSG_ORDER_STOP).then(function (yes) {
      if (!yes) return;
      return runSave(function () {
        orderStop(o);
        soWriteNow();
        pushSoon();
        closeModal();
        kRender();
        return Promise.resolve();
      }, MSG_ORDER_STOPPED);
    });
  },
  'order-save': function (el) {
    var o = orderById(el.dataset.id);
    if (!o) { uiNoDialog('order-save', el.dataset.id); return; }
    var p = orderRead(), bad = orderValid(p);
    if (bad) { toast(bad, 4000, 'bad'); return; }
    return runSave(function () {
      // מחודש התוקף שבטופס — ולא מהחודש שמוצג במסך הבית
      orderNewVersion(o, p, p.valid_from_month);
      soWriteNow();
      pushSoon();
      closeModal();
      kRender();
      return Promise.resolve();
    }, MSG_SAVED_LOCAL);
  },
  // היעד נשמר לשנה ולא לחודש — שורה לחודש הייתה טבלת תקופות, שנשברת בכל תקופה שלא הוזנה.
  'pledge-edit': function (el) {
    var y = String(el.dataset.id || '');
    if (!y) { uiNoDialog('pledge-edit', 'year'); return; }
    openModal(MSG_PLEDGE_EDIT + hebYearLabelFull(y),
      '<div data-ks><div class="fld"><label for="p-amt">סכום</label>' +
      '<input id="p-amt" data-amt type="text" inputmode="decimal" autocomplete="off" value="' +
      esc(pledgeOfYear(y)) + '"></div></div>',
      '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
      '<button class="btn" data-act="pledge-save" data-id="' + esc(y) +
      '" data-ksave>' + icon('save') + 'שמירה</button>');
  },
  'pledge-save': function (el) {
    var inp = kQ('#p-amt'), y = Number(el.dataset.id);
    if (!inp) { uiNoDialog('pledge-save', 'p-amt'); return; }
    var v = readNum(inp, null);
    if (v === null || v < 0) { toast(MSG_NEED_AMOUNT, 4000, 'warn'); return; }
    return runSave(function () {
      var l = kLive(MIRROR.k_pledges), i, row = null;
      // המזהה הוא השנה — שני מכשירים שקובעים את אותה שנה מגיעים לאותה שורה.
      for (i = 0; i < l.length; i++) if (idEq(l[i].client_id, y)) { row = l[i]; break; }
      if (!row) row = { client_id: String(y), pledge_heb_year: y, deleted: false };
      row.pledge = v;
      row.updated_at = Date.now();
      localPut('k_pledges', row);
      pushSoon();
      closeModal();
      kRender();
      return Promise.resolve();
    }, MSG_SAVED_LOCAL);
  },
  // הפתיחה זורעת את ברירות המחדל — הרשימה שנראתה עד כה היא נפילה-חזרה בלי מזהים, ועריכה וגרירה דורשות שורה.
  // שנה אחת פתוחה בכל פעם — שתי שנים פתוחות הן הרשימה הארוכה שהקיבוץ בא למנוע.
  'arch-year': function (el) {
    view.archYear = view.archYear === el.dataset.id ? null : el.dataset.id;
    kRender();
  },
  'look-toggle': function (el) {
    var k = el.dataset.id;
    view.lookOpen = view.lookOpen === k ? null : k;
    if (view.lookOpen) lookupSeed(k, k === 'source' ? SRC_DEFAULT : METHOD_DEFAULT);
    kRender();
  },
  'look-add': function (el) {
    var k = el.dataset.id;
    openModal(MSG_WAY_NEW, lookupFormHTML(null), lookupFootHTML(null, k));
  },
  'look-edit': function (el) {
    var r = lookupById(el.dataset.id);
    if (!r) { uiNoDialog('look-edit', el.dataset.id); return; }
    openModal(MSG_EDIT + ' · ' + r.label, lookupFormHTML(r), lookupFootHTML(r, r.kind));
  },
  'look-save': function (el) {
    var inp = kQ('#l-label');
    if (!inp) { uiNoDialog('look-save', 'l-label'); return; }
    var txt = inp.value.trim(), id = el.dataset.id, kind = el.dataset.k;
    if (!txt) { toast(MSG_NEED_LABEL, 4000, 'warn'); return; }
    // השורה שנערכת מוחרגת מהבדיקה — אחרת היא מתנגשת בעצמה.
    var others = lookupRows(kind).filter(function (x) { return !idEq(x.client_id, id); })
      .map(function (x) { return x.label; });
    if (uniqHas(others, txt)) { toast(MSG_WAY_DUP, 4000, 'warn'); return; }
    return runSave(function () {
      var r = id ? lookupById(id) : null;
      if (r) { r.label = txt; }
      else r = { client_id: newClientId(), kind: kind, label: txt,
                 sort: lookupRows(kind).length + 1, deleted: false };
      r.updated_at = Date.now();
      localPut('k_lookups', r);
      pushSoon();
      closeModal();
      kRender();
      return Promise.resolve();
    }, MSG_SAVED_LOCAL);
  },
  'done-close': function () { view.screen = 'month'; view.flow = null; kRender(); },
  'sw-apply': function (el) { swApply(el); },
  'sw-dismiss': function () { swHideUpdate(); }
};

// ── המאזינים הגלובליים ──
// מאזין אחד לכל אירוע, בהאצלה מ-document — המסכים נבנים מחדש בכל רינדור, ומאזין שנקשר לאלמנט מת איתו.
Object.assign(DOM_ACTIONS, GAUTH_ACTIONS, DATEPAIR_ACTIONS);
actWire(DOM_ACTIONS);

// הרשימה הנפתחת בליבה — ההקלדה מסננת, והמיקוד פותח את הרשימה.
// focusin ולא focus — focus אינו עולה בעץ, ושדה בדיאלוג נבנה מחדש בכל שלב.
document.addEventListener('input', function (e) { comboInput(e); });
document.addEventListener('focusin', comboFocus);
// בורר התאריך — גלגל שנעצר קובע את היום; scroll אינו עולה בעץ, ולכן בלכידה.

// הכפתור הצף במעטפת הסטטית — האייקון נכנס מכאן, כי index.html אינו נושא את הסט.


// גרירת המטבע קודמת לגרירה לסידור — שתיהן על אירועי מצביע, והמטבע נתפס רק במסך האישור.
// הגרירה לסידור במנגנון שבליבה.
document.addEventListener('pointerdown', function (e) { if (!coinDown(e)) dragDown(e); });
document.addEventListener('pointermove', function (e) { if (!coinMove(e)) dragMove(e); });
document.addEventListener('pointerup', function (e) { if (!coinUp(e)) dragUp(e); });
document.addEventListener('pointercancel', function (e) { if (!coinUp(e)) dragCancel(e); });

// ── העלייה ──
function kBoot() {
  shell.kRender = kRender;
  // הליבה עולה לפני הציור הראשון — המסך עולה מהמראה, והסימונים הממתינים מוצגים מהשנייה הראשונה.
  bootRun();
  // הפתיחה בחודש של היום ולא בחודש האחרון שיש לו נתונים — חודש ריק נפתח ריק.
  view.monthKey = nowMonthKey() || null;
  kRender();
  kSyncPull().then(function () {
    if (soWriteNow()) pushSoon();
    kRender();
  });
}

// המופעים עד החודש של השעון — בעלייה ואחרי כל שינוי בהוראה, כדי שמופע שירד ייכתב מחדש בערכים החדשים.
function soWriteNow() {
  var made = soEnsureThroughNow(), i;
  for (i = 0; i < made.length; i++) localPut('k_so_instances', made[i]);
  return made.length;
}

// האחסון נפתח לפני כל קריאה ממנו — אחרי שה-CFG הוגדרו, כי המרשם קורא אותם.
await lsOpen();
// הלקוח — עם הסשן של האפליקציה (core/gauth.js), לפני הכניסה ולפני הסנכרון
S.sb = sbWatch(window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, gauthClientOpts()));
window.bootOk();
// הכניסה — מסך הכניסה מעל הכל, עד שנכנס משתמש מהרשימה; והסנכרון רק אחריה
await gauthGate();
kBoot();
