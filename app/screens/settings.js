// app/screens/settings.js — מסך ההגדרות והוראות הקבע
import { MSG_FILL_ALL, dayToday, readNum } from '../../core/util.js';
import { idEq, newClientId } from '../../core/sync.js';
import { MIRROR } from '../../core/mirror.js';
import { dragDef, dragOrder, esc, uiNoDialog } from '../../core/ui.js';
import { hebYearLabelFull } from '../../core/hebrew.js';
import { EPS, METHOD_DEFAULT, MSG_NEED_AMOUNT, MSG_NEED_DAY, MSG_NEED_DESC, MSG_NO_ORDERS,
         MSG_ORDERS_TITLE, MSG_ORDER_DAY, MSG_ORDER_FROM, MSG_ORDER_FROM_NOW, MSG_ORDER_NEW, MSG_SETTINGS_TITLE,
         MSG_WAY_INCOME, MSG_WAY_LABEL, MSG_WAY_NEW, MSG_WAY_TZEDAKAH,
         SRC_DEFAULT } from '../constants.js';
import { shell, view } from '../state.js';
import { icon } from '../icons.js';
import { gauthCardHTML } from '../../core/gauth.js';
import { footHTML, kKill, kLive, kQ, kSortMonthKeys, kSortYears, localPut, lookupRows, money,
         monthByKey, monthTitle, monthsSorted, nextMonthOf, nowMonthKey, ordersLive, pledgeOfYear,
         prevMonthOf, pushSoon, tabHeadHTML, gmOf, gmShift, gmLabel } from '../domain.js';

// הוראת קבע מחויבת באשראי או בהעברה בלבד — רשימת המקורות שבהגדרות היא של התנועות ולא של ההוראות.
var ORDER_METHODS = ['אשראי', 'העברה בנקאית'];

// הכפתור בתוך הכרטיס — כפתור שנצמד לכרטיס הבא נקרא כשייך לו.
function ordersCardHTML() {
  var os = ordersLive();
  return '<div class="card"><h2>' + esc(MSG_ORDERS_TITLE) + '</h2>' +
    (os.length ? '<ul class="det drag">' + os.map(function (o) {
      return '<li data-act="order-edit" data-drag="order" data-id="' + esc(o.client_id) + '">' +
             '<span class="grip" data-grip aria-hidden="true">⠿</span>' +
             '<span class="nm">' + esc(o.name) + '</span>' +
             '<span class="tag">' + esc('יום ' + o.day_of_month) + '</span>' +
             '<span class="amt">' + money(o.amount) + '</span></li>';
    }).join('') + '</ul>'
     : '<div class="empty">' + esc(MSG_NO_ORDERS) + '</div>') +
    '<button class="btn ghost card-add" data-act="order-add">' + esc(MSG_ORDER_NEW) + '</button>' +
    '</div>';
}

// גרירה מהידית קובעת את סדר ההוראות — כאן ובפירוט של כל חודש; הסדר נכתב לכל ההוראות הפעילות מה-DOM הסופי.
dragDef('order', function (list, kind) {
  var ids = dragOrder(list, kind, 'data-id'), os = ordersLive(), by = {}, changed = false;
  os.forEach(function (o) { by[String(o.client_id)] = o; });
  ids.forEach(function (id, i) {
    var o = by[String(id)];
    if (!o || +o.sort === i + 1) return;
    o.sort = i + 1; o.updated_at = Date.now();
    localPut('k_standing_orders', o); changed = true;
  });
  if (changed) { pushSoon(); shell.kRender(); }
});

function lookupCardHTML(kind, title, dflt) {
  var open = view.lookOpen === kind;
  var rows = open ? lookupRows(kind) : [];
  var labels = open && !rows.length ? dflt : null;
  return '<div class="card"><h2 class="fold" data-act="look-toggle" data-id="' + esc(kind) + '">' +
    esc(title) + '<span class="st">' + icon(open ? 'up' : 'down') + '</span></h2>' +
    (!open ? '' :
      '<ul class="det drag">' +
      (labels ? labels.map(function (x) {
        return '<li><span class="det-ic">' + icon('other') + '</span>' +
               '<span class="nm">' + esc(x) + '</span></li>';
      }).join('')
      : rows.map(function (r) {
        return '<li data-act="look-edit" data-drag="' + esc(kind) + '" data-id="' + esc(r.client_id) + '">' +
               '<span class="grip" data-grip aria-hidden="true">⠿</span>' +
               '<span class="nm">' + esc(r.label) + '</span></li>';
      }).join('')) + '</ul>' +
      '<button class="btn ghost card-add" data-act="look-add" data-id="' + esc(kind) + '">' +
      esc(MSG_WAY_NEW) + '</button>') +
    '</div>';
}

// ── הוראות קבע — עריכה פותחת גרסה ──
// התוקף בחודשים לועזיים, כמו החיוב בבנק. עריכה חלה מחודש התוקף שבטופס והלאה: הישנה מקבלת תוקף עד החודש שלפניו,
// ומופעים שכבר נספרו אינם משתנים.
function orderNewVersion(o, patch, fromGm) {
  if (!fromGm) { uiNoDialog('orderNewVersion', 'from'); return null; }
  var old = kLive(MIRROR.k_standing_orders).filter(function (x) {
    return idEq(x.client_id, o.client_id);
  })[0];
  // עריכה מתחילת ההוראה אינה גרסה — הישנה הייתה נשארת בלי אף חודש, והשורה מתעדכנת במקומה.
  if (old && (!old.valid_from_month || fromGm <= old.valid_from_month)) {
    ['name', 'amount', 'day_of_month', 'method'].forEach(function (f) { if (patch[f] != null) old[f] = patch[f]; });
    old.valid_from_month = fromGm;
    old.updated_at = Date.now();
    localPut('k_standing_orders', old);
    orderDropInstancesFrom(old, '');
    return old;
  }
  if (old) {
    old.valid_to_month = gmShift(fromGm, -1);
    old.active = false;
    old.updated_at = Date.now();
    localPut('k_standing_orders', old);
    // מופעי הגרסה הישנה מהחודש הזה והלאה יורדים — החדשה כותבת את שלה, ושניהם יחד היו נספרים פעמיים.
    orderDropInstancesFrom(old, fromGm);
  }
  var next = {
    client_id: newClientId(), name: patch.name != null ? patch.name : o.name,
    amount: patch.amount != null ? patch.amount : o.amount,
    day_of_month: patch.day_of_month != null ? patch.day_of_month : o.day_of_month,
    method: patch.method != null ? patch.method : o.method,
    category: o.category, active: true,
    valid_from_month: fromGm, valid_to_month: null,
    supersedes_client_id: o.client_id, sort: o.sort == null ? null : o.sort, updated_at: Date.now(), deleted: false
  };
  localPut('k_standing_orders', next);
  return next;
}

// מופעי ההוראה מחודש לועזי נתון והלאה יורדים; '' — כולם, ובעדכון במקום הסכום נכתב מחדש במופע הבא.
function orderDropInstancesFrom(o, fromGm) {
  kLive(MIRROR.k_so_instances).forEach(function (x) {
    if (!idEq(x.standing_order_client_id, o.client_id)) return;
    if (fromGm && String(x.due_month || '') < fromGm) return;
    kKill('k_so_instances', x);
  });
}

// הפסקה ולא מחיקה — ההוראה אינה נספרת מהחודש הלועזי הנוכחי והלאה, והחודשים שעברו נשארים כמו שהם.
// הוראה שעוד לא התחילה יורדת כולה — אין לה חודש שנספר.
function orderStop(o) {
  var now = gmOf(dayToday());
  if (!o.valid_from_month || o.valid_from_month >= now) { kKill('k_standing_orders', o); return; }
  o.valid_to_month = gmShift(now, -1);
  o.active = false;
  o.updated_at = Date.now();
  localPut('k_standing_orders', o);
  orderDropInstancesFrom(o, now);
}

// day_of_month הוא יום בחודש הלועזי, בין 1 ל-31 — בחודש קצר ממנו, היום האחרון שלו.
// חודשי הבחירה — שנים עשר חודשי השנה הלועזית הנוכחית; ובעריכה גם חודש התחלת ההוראה, מסומן «תחילת ההוראה», גם כשהוא מחוץ לשנה.
function monthOptions(extra) {
  var y = gmOf(dayToday()).slice(0, 4), out = [], i;
  for (i = 1; i <= 12; i++) out.push(y + '-' + (i < 10 ? '0' : '') + i);
  if (extra && out.indexOf(extra) < 0) out.push(extra);
  return out.sort();
}

function orderFormHTML(o) {
  var list = ORDER_METHODS;
  var from = (o && o.valid_from_month) || gmOf(dayToday());
  return '<div data-ks>' +
    '<div class="fld"><label for="o-amt">סכום</label>' +
    '<input id="o-amt" data-amt type="text" inputmode="decimal" autocomplete="off" value="' +
    esc(o ? o.amount : '') + '"></div>' +
    '<div class="fld"><label for="o-name">פירוט</label>' +
    '<input id="o-name" type="text" autocomplete="off" value="' +
    esc(o ? o.name : '') + '"></div>' +
    '<div class="fld"><label for="o-method">אופן</label><select id="o-method">' +
    list.map(function (x) {
      return '<option value="' + esc(x) + '"' +
             (o && o.method === x ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('') + '</select></div>' +
    '<div class="fld"><label for="o-day">' + esc(MSG_ORDER_DAY) + '</label>' +
    '<input id="o-day" type="text" inputmode="numeric" autocomplete="off" value="' +
    esc(o ? o.day_of_month : '') + '"></div>' +
    // לא רטרואקטיבית — מופעים של חודשים קודמים כבר נספרו, ושינוי בדיעבד היה מזיז חודש סגור.
    '<div class="fld"><label for="o-from">' + esc(MSG_ORDER_FROM) + '</label>' +
    '<select id="o-from">' + monthOptions(o && o.valid_from_month).map(function (g) {
      return '<option value="' + esc(g) + '"' + (g === from ? ' selected' : '') + '>' +
             esc(gmLabel(g) + (o && g === o.valid_from_month ? ' · ' + MSG_ORDER_FROM_NOW : '')) + '</option>';
    }).join('') + '</select></div></div>';
}

// מחזירה null כששדה אינו ב-DOM — קריאה משדה חסר הייתה זורקת, והמסלול נגמר בלי הסבר.
function orderRead() {
  var a = kQ('#o-amt'), nm = kQ('#o-name'), me = kQ('#o-method'), dy = kQ('#o-day');
  var fr = kQ('#o-from');
  if (!a || !nm || !me || !dy || !fr) { uiNoDialog('orderRead', 'o-amt'); return null; }
  return { amount: readNum(a, null), name: nm.value.trim(),
           method: me.value, day_of_month: readNum(dy, null),
           valid_from_month: fr.value };
}

function orderValid(p) {
  if (!p) return MSG_FILL_ALL;
  if (p.amount === null || p.amount <= EPS) return MSG_NEED_AMOUNT;
  if (!p.name) return MSG_NEED_DESC;
  if (p.day_of_month === null || p.day_of_month < 1 || p.day_of_month > 31) return MSG_NEED_DAY;
  if (!p.valid_from_month) return MSG_FILL_ALL;
  return '';
}

// ── ההגדרות ──
// השנים נגזרות מהשרשרת ומהשורות הקיימות — רשימת שנים מוקלדת נגמרת.
function lookupById(id) {
  var l = kLive(MIRROR.k_lookups), i;
  for (i = 0; i < l.length; i++) if (idEq(l[i].client_id, id)) return l[i];
  return null;
}

function lookupFormHTML(r) {
  return '<div data-ks><div class="fld"><label for="l-label">' +
    esc(MSG_WAY_LABEL) + '</label>' +
    '<input id="l-label" type="text" autocomplete="off" value="' +
    esc(r ? r.label : '') + '"></div></div>';
}

// כפתור אחד לשני המסלולים — שני ליטרלים הם שני מקומות שבהם data-ksave יכול להישמט.
function lookupFootHTML(r, kind) {
  return '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="look-save" data-id="' + esc(r ? r.client_id : '') +
    '" data-k="' + esc(kind) + '" data-ksave>' + icon('save') + 'שמירה</button>';
}

function pledgeYears() {
  var seen = {}, out = [], ms = monthsSorted(true), l = kLive(MIRROR.k_pledges), i;
  for (i = 0; i < ms.length; i++) seen[ms[i].year] = true;
  for (i = 0; i < l.length; i++) seen[l[i].pledge_heb_year] = true;
  for (i in seen) if (Object.prototype.hasOwnProperty.call(seen, i)) out.push(Number(i));
  return kSortYears(out);
}

// שנה שאין לה שורה היא אפס, ולא כשל.
function pledgeCardHTML() {
  var ys = pledgeYears();
  if (!ys.length) return '';
  return '<div class="card"><h2>יעד פלעדזש שנתי</h2><ul class="det">' +
    ys.map(function (y) {
      return '<li data-act="pledge-edit" data-id="' + esc(y) + '">' +
             '<span class="det-ic">' + icon('amount') + '</span>' +
             '<span class="nm">' + esc(hebYearLabelFull(y)) + '</span>' +
             '<span class="amt">' + money(pledgeOfYear(y)) + '</span></li>';
    }).join('') + '</ul></div>';
}

function settingsScreenHTML() {
  return tabHeadHTML(MSG_SETTINGS_TITLE) +
    pledgeCardHTML() +
    ordersCardHTML() +
    // אין לאחד את שני אוצרות המילים לרשימה אחת — רשימה מעורבת מציעה בהכנסה את מה ששייך לצדקה.
    lookupCardHTML('method', MSG_WAY_INCOME, METHOD_DEFAULT) +
    lookupCardHTML('source', MSG_WAY_TZEDAKAH, SRC_DEFAULT) +
    gauthCardHTML() + // החשבון — בתחתית: המשתמש, «משתמשים» למנהל, התראות ויציאה
    footHTML();
}

export { lookupById, lookupFootHTML, lookupFormHTML, orderFormHTML, orderNewVersion, orderStop,
         orderRead, orderValid, settingsScreenHTML };
