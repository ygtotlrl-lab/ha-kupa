// app/screens/month.js — מסך החודש ותהליך הרישום
import { MSG_DELETE, MSG_FILL_ALL, dayIso, dayNoon, dayToday, readNum } from '../../core/util.js';
import { idEq } from '../../core/sync.js';
import { MIRROR } from '../../core/mirror.js';
import { ask, closeModal, dragDef, methodGridHTML, methodIcon, esc, lookupDragApply, lookupList, openModal, toast,
         uiNoDialog } from '../../core/ui.js';
import { hebDayLabel, hebIsLeap, hebMonthNames, hebToGreg, hebYearInfo, hebYearLabelFull } from '../../core/hebrew.js';
import { CAT_LIST, MSG_ADD_INCOME, MSG_ADD_TZEDAKAH, EPS, GREG_MONTHS, METHOD_DEFAULT, MSG_DEDUCT_CHK, MSG_DELETED, MSG_DEL_POST, MSG_DEL_PRE,
         MSG_EMPTY_PRE, MSG_NEED_AMOUNT, MSG_NEED_DESC, MSG_ORDERS_TITLE, MSG_SUM_INCOME,
         MSG_SEC_INCOME, MSG_SEC_TZEDAKAH, MSG_SUM_TZEDAKAH, MSG_UNDO, SRC_DEFAULT, MSG_PICK_KIND, MSG_PICK_CAT } from '../constants.js';
import { datePairHTML } from '../../core/datepair.js';
import { stepsBad, stepsDay, stepsFaces, stepsField, stepsList, stepsOpen } from '../../core/steps.js';
import { shell, view } from '../state.js';
import { icon } from '../icons.js';
import { assetIcon, chainOf, compCardHTML, detailRowHTML, footHTML, kHeb, kKill, kLive, kQ,
         kSortDescriptions, kSortEntries, localPut, money, monthByKey, monthGreg,
         monthRows, proofDue, proofOf, proofValid, pushSoon, signed, splitHTML } from '../domain.js';

// ההגהה — שורה אחת מתחת לכותרת, בחודש שהסתיים: אושר — תגית רכה ובה מי ומתי; לא אושר, או שהאישור בוטל בשינוי — כפתור.
function proofLineHTML(k) {
  if (!proofDue(k)) return '';
  var p = proofOf(k);
  if (proofValid(k)) {
    var d = new Date(+p.updated_at);
    return '<div class="proof"><span class="proof-ok">' + icon('good') + 'עבר הגהה' + (p.checked_by ? ' · ' + esc(p.checked_by) : '') +
           ' · ' + d.getDate() + '.' + (d.getMonth() + 1) + '</span></div>';
  }
  return '<div class="proof"><button class="proof-btn" data-act="proof-mark">' + icon('good') + 'סימון שעבר הגהה</button>' +
         (p ? '<span class="proof-gone">האישור בוטל — נרשם שינוי אחרי ההגהה</span>' : '') + '</div>';
}

function monthScreenHTML() {
  var m = monthByKey(view.monthKey);
  if (!m) return '<div class="card"><div class="empty">' +
             '<div class="skel"></div><div class="skel"></div></div></div>' + footHTML();
  var c = chainOf(view.monthKey, true) || {};
  var rows = kSortEntries(monthRows(view.monthKey));

  // החץ קו דק בתוך עיגול רך, ופונה החוצה — לחודש שעוברים אליו; אזור המגע גדול מהעיגול
  var chev = function (name) { return '<span class="mnav-dot">' + icon(name) + '</span>'; };
  var h = '<div class="mrow">' +
       '<button class="mnav" data-act="month-prev" aria-label="חודש קודם">' + chev('prev') + '</button>' +
       '<span class="mid"><span class="mname">' + esc(m.name) + '</span>' +
       '<span class="myear">' + esc(hebYearLabelFull(m.year)) + ' • <span class="ltr">' + esc(monthGreg(m.key)) + '</span></span></span>' +
       '<button class="mnav" data-act="month-next" aria-label="חודש הבא">' + chev('next') + '</button>' +
       '</div>' + proofLineHTML(m.key);

  // הראש: שני הרכיבים והסיכום — במחשב שלושה כרטיסים בשורה, בטאבלט שני הרכיבים זה לצד זה והסיכום מתחת, ובטלפון זה מעל זה
  h += '<div class="top3">' +
       compCardHTML('חומש', '', c.chumashDue, c.chumash, c.chumashCarry, c.tzedakah, c.balance) +
       compCardHTML('פלעדזש', 'peach', c.pledgeDue, c.pledge, c.pledgeCarry, c.tzedakah, c.pledgeBalance) +
       '<div class="sumbox"><div class="inc">' + esc(MSG_SUM_INCOME) +
       '<b>' + signed(c.income || 0) + '</b></div>' +
       '<div class="inc">' + esc(MSG_SUM_TZEDAKAH) +
       '<b>' + signed(c.tzedakah || 0) + '</b></div>' +
       '<div class="inc sub">' + splitHTML(c) + '</div></div></div>';

  // הפירוט — שלושה חלקים, כל אחד מהחדש לישן: הכנסות · צדקה · הוראות קבע.
  // בטלפון ובטאבלט — כרטיס אחד ובורר (הכל · הכנסות · צדקה · הוראות קבע), וחלק ריק אינו מוצג;
  // במחשב — שלושה כרטיסים זה לצד זה, וחלק ריק — כרטיס עם «אין».
  var inc = rows.filter(function (r) { return r.source !== 'standing' && r.type === 'income'; });
  var tz = rows.filter(function (r) { return r.source !== 'standing' && r.type !== 'income'; });
  var std = rows.filter(function (r) { return r.source === 'standing'; });
  var secs = [['inc', MSG_SEC_INCOME, inc], ['tz', MSG_SEC_TZEDAKAH, tz], ['so', MSG_ORDERS_TITLE, std]];
  // «הכל» — רשימה אחת לפי הזמן: הפעולה האחרונה ראשונה (התאריך, ובתוכו — מה שנרשם אחרון)
  var allRows = rows.slice().sort(function (a, b) {
    var x = String(b.entry_date || ''), y = String(a.entry_date || '');
    if (x !== y) return x < y ? -1 : 1;
    return (+b.updated_at || 0) - (+a.updated_at || 0);
  });
  var tab = view.detTab || 'all';
  if (tab !== 'all' && !secs.some(function (x) { return x[0] === tab && x[2].length; })) tab = 'all';
  if (!rows.length) {
    h += '<div class="card"><div class="empty">' + esc(MSG_EMPTY_PRE + m.name) + '</div></div>';
  } else {
    var segs = [['all', 'הכל']].concat(secs.filter(function (x) { return x[2].length; }).map(function (x) { return [x[0], x[1]]; }));
    h += '<div class="det-wrap" data-tab="' + tab + '"><h2 class="det-h">פירוט</h2>' +
         '<div class="det-seg" role="tablist">' + segs.map(function (x) {
           return '<button role="tab" aria-selected="' + (x[0] === tab) + '" class="' + (x[0] === tab ? 'on' : '') + '" data-act="det-tab" data-id="' + x[0] + '">' + esc(x[1]) + '</button>';
         }).join('') + '</div>' +
         '<section class="det-sec det-all" data-sec="all"><ul class="det">' + allRows.map(detailRowHTML).join('') + '</ul></section>' +
         secs.map(function (x) {
           return '<section class="det-sec' + (x[2].length ? '' : ' is-empty') + '" data-sec="' + x[0] + '"><h3 class="subhd">' + esc(x[1]) + '</h3>' +
             (x[2].length ? '<ul class="det">' + x[2].map(detailRowHTML).join('') + '</ul>' : '<div class="empty">אין ' + esc(x[1]) + ' החודש</div>') +
             '</section>';
         }).join('') + '</div>';
  }
  // הביטול הוא כפתור על המסך ולא טקסט בטוסט — טוסט אינו אתר לחיצה.
  if (UNDO.row)
    h += '<button class="btn ghost" data-act="entry-undo">' + esc(MSG_UNDO) + '</button>';
  return h + footHTML();
}

// ── שני תהליכי הרישום ──
// אין לקרוא שדה מה-DOM אחרי מעבר מסך — האלמנט כבר אינו שם; הטיוטה מחזיקה את הערך.
dragDef('method', lookupDragApply);
dragDef('source', lookupDragApply);

// הפירוטים הנרשמים ביותר בסוג הזה — הכנסה וצדקה הם שני אוצרות מילים, ורשימה מעורבת מציעה את מה שאינו שייך.
// חמישה בפתיחה, ו«עוד אפשרויות» — עד שלושים; ההקלדה מסננת ברכיב המשותף.
var DESC_SHOW = 5, DESC_MORE = 30;
function descSuggest(type) {
  var seen = {}, l = kLive(MIRROR.k_entries), i, d;
  for (i = 0; i < l.length; i++) {
    if (type && l[i].type !== type) continue;
    d = (l[i].description || '').trim();
    if (!d) continue;
    seen[d] = (seen[d] || 0) + 1;
  }
  return kSortDescriptions(Object.keys(seen), seen);
}

// ── רישום — בשלבים, כמו בבנק (core/steps.js): מה לרשום ⟵ הפירוט ⟵ הקטגוריה (בצדקה) ⟵ האופן ⟵ הסכום והתאריך ⟵ אישור;
// ואחריו, במסך נפרד, גרירת המטבע — והיא הרישום עצמו ──
function isInc(d) { return d.type === 'income'; }
// הנרשמים ביותר — בעיגולים, והבאים אחריהם ברשימה; ההקלדה מסננת את כולם
function descItems(d, q) {
  return descSuggest(d.type).filter(function (x) { return !q || x.indexOf(q) >= 0; }).slice(q ? 0 : DESC_SHOW, DESC_MORE);
}
function descListHTML(d, q) {
  var l = descItems(d, q);
  return l.length ? stepsList([{ rows: l.map(function (x) { return { id: x, name: x, on: x === d.description }; }) }]) : '';
}
var ST_TYPE = {
  title: 'מה לרשום?',
  html: function (d) {
    return stepsList([{ rows: [{ id: 'income', name: MSG_ADD_INCOME, ico: assetIcon('asset-wallet'), on: isInc(d) },
                               { id: 'tzedakah', name: MSG_ADD_TZEDAKAH, ico: assetIcon('asset-kupa'), on: d.type === 'tzedakah' }] }]);
  },
  pick: function (d, id) { if (d.type !== id) { d.type = id; d.description = d.method = d.category = ''; if (id !== 'income' && d.amount !== null) d.amount = Math.abs(d.amount); } },
  check: function (d) { if (d.type) return true; stepsBad(MSG_PICK_KIND); return false; },
  chip: function (d) { return isInc(d) ? MSG_ADD_INCOME : MSG_ADD_TZEDAKAH; },
  sum: function (d) { return [['סוג', isInc(d) ? MSG_ADD_INCOME : MSG_ADD_TZEDAKAH]]; }
};
var ST_DESC = {
  next: true, to: 'לפירוט',
  html: function (d) {
    return stepsFaces(descSuggest(d.type).slice(0, DESC_SHOW).map(function (x) { return { id: x, name: x }; })) +
      stepsField('פירוט', '<input id="f-desc" type="text" autocomplete="off" placeholder=" " value="' + esc(d.description) + '">') +
      '<div id="f-desc-list">' + descListHTML(d, '') + '</div>';
  },
  wire: function (el, d) { kQ('#f-desc').addEventListener('input', function () { kQ('#f-desc-list').innerHTML = descListHTML(d, this.value.trim()); }); },
  read: function (d) { d.description = kQ('#f-desc').value.trim(); },
  check: function (d) { if (d.description) return true; stepsBad(MSG_NEED_DESC, 'f-desc'); return false; },
  pick: function (d, id) { d.description = id; },
  chip: function (d) { return d.description; },
  sum: function (d) { return [['פירוט', d.description]]; }
};
var ST_CAT = {
  title: 'איזו צדקה?', to: 'לקטגוריה',
  html: function (d) { return stepsList([{ rows: CAT_LIST.map(function (x) { return { id: x, name: x, on: d.category === x }; }) }]); },
  pick: function (d, id) { d.category = id; },
  check: function (d) { if (d.category) return true; stepsBad(MSG_PICK_CAT); return false; },
  chip: function (d) { return d.category; },
  sum: function (d) { return [['קטגוריה', d.category]]; }
};
var ST_METHOD = {
  title: 'באיזה אופן?', to: 'לאופן',
  // הרשת של הליבה — עיגול ובו אייקון האמצעי, והשם מתחתיו; הערך בשדה הנסתר f-method.
  html: function (d) {
    return '<input type="hidden" id="f-method" value="' + esc(d.method) + '">' +
      methodGridHTML({ target: 'f-method', list: isInc(d) ? lookupList('method', METHOD_DEFAULT) : lookupList('source', SRC_DEFAULT), cur: d.method, label: 'אופן',
        ico: function (l) { return icon(methodIcon(l)); } });
  },
  read: function (d) { d.method = kQ('#f-method').value; },
  check: function (d) { if (d.method) return true; stepsBad(MSG_FILL_ALL); return false; },
  chip: function (d) { return d.method; },
  sum: function (d) { return [['אופן', d.method]]; }
};
var ST_MORE = {
  to: 'לבחירת סכום',
  html: function (d) {
    return stepsField('כמה?', '<input id="f-amount" data-amt type="text" inputmode="decimal" autocomplete="off" value="' + esc(d.amount === null ? '' : String(Math.abs(d.amount))) + '">') +
      // במקלדת המספרים אין מינוס — הסימון הוא שהופך את הסכום לניכוי.
      (isInc(d) ? deductChkHTML('f-deduct', d.amount !== null && d.amount < 0) : '') + datePairHTML('f', d.entry_date);
  },
  read: function (d) {
    d.amount = readNum(kQ('#f-amount'), null);
    if (isInc(d)) d.amount = deductAmount(d.amount, kQ('#f-deduct'));
    var x = kQ('#f-date'); if (x && x.value) d.entry_date = x.value;
  },
  // בהכנסה מותר סכום שלילי — הוא ניכוי הוצאה; בצדקה הוא חייב להיות גדול מאפס.
  check: function (d) {
    if (d.amount !== null && (isInc(d) ? Math.abs(d.amount) : d.amount) > EPS) return true;
    stepsBad(MSG_NEED_AMOUNT, 'f-amount'); return false;
  },
  chip: function (d) { return amtText(d.amount); },
  sum: function (d) { return [['כמה', amtText(d.amount)], ['מתי', stepsDay(d.entry_date) + ' · ' + hebText(d.entry_date)]]; }
};
function amtText(v) { return v < 0 ? '−' + money(-v) : money(v); }
function hebText(iso) { var h = kHeb(iso); return h ? hebDayLabel(h.day) + ' ' + h.monthName : ''; }
var REC = {
  title: 'רישום חדש', okLab: 'המשך לאישור',
  sub: function (d) { return hebText(d.entry_date) + ' ' + hebYearLabelFull(kHeb(d.entry_date).year); },
  steps: function (d) {
    var inc = isInc(d);
    return [ST_TYPE, Object.assign({}, ST_DESC, { title: inc ? 'ממה ההכנסה?' : 'למי הצדקה?' })].concat(inc ? [] : [ST_CAT], [ST_METHOD, Object.assign({}, ST_MORE, { title: inc ? 'פרטי ההכנסה' : 'פרטי הצדקה' })]);
  },
  save: function (d) {
    view.flow = d.type; view.draft = d; view.screen = 'slide';
    return Promise.resolve(true).then(function (v) { setTimeout(shell.kRender, 0); return v; });
  }
};
function flowStart() { stepsOpen(REC, { type: '', amount: null, description: '', method: '', category: '', entry_date: dayToday() }); }
// חזרה ממסך המטבע — לאישור, והפרטים כמו שמולאו
function flowReopen() { stepsOpen(REC, view.draft, 'sum'); }

function deductChkHTML(id, on) {
  return '<label class="fld chk"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') +
         '><span>' + esc(MSG_DEDUCT_CHK) + '</span></label>';
}

// הסכום מוקלד בלי סימן, והסימון קובע אותו — מינוס שהוקלד ביד אינו נספר פעמיים.
function deductAmount(v, chk) {
  if (v === null) return null;
  return chk && chk.checked ? -Math.abs(v) : Math.abs(v);
}

// ── עריכה ומחיקה רכה ──
var UNDO = { row: null, timer: null };

function entryById(id) {
  var l = kLive(MIRROR.k_entries), i;
  for (i = 0; i < l.length; i++) if (idEq(l[i].client_id, id)) return l[i];
  return null;
}

function entryDelete(id) {
  var r = entryById(id);
  closeModal();
  if (!r) { uiNoDialog('entryDelete', id); return Promise.resolve(); }
  return ask(MSG_DELETE, MSG_DEL_PRE + r.description + ' ' + money(r.amount) + MSG_DEL_POST,
             MSG_DELETE, null, null, true).then(function (yes) {
    if (!yes) return;
    var copy = JSON.parse(JSON.stringify(r));
    kKill('k_entries', r);
    UNDO.row = copy;
    if (UNDO.timer) clearTimeout(UNDO.timer);
    UNDO.timer = setTimeout(function () { UNDO.row = null; pushSoon(); }, 5000);
    shell.kRender();
    toast(MSG_DELETED + ' · ' + MSG_UNDO, 5000, 'good');
  });
}

function entryUndo() {
  if (!UNDO.row) return;
  var r = UNDO.row;
  r.deleted = false; r.deleted_at = null; r.deleted_by = null; r.updated_at = Date.now();
  localPut('k_entries', r);
  UNDO.row = null;
  if (UNDO.timer) clearTimeout(UNDO.timer);
  pushSoon();
  shell.kRender();
}

export { deductAmount, deductChkHTML, entryById, entryDelete, entryUndo, flowReopen, flowStart, monthScreenHTML };
