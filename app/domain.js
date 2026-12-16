// app/domain.js — החישוב, התקופה, הוראות הקבע והסנכרון
import { dayAdd, dayIso, dayNoon, dayToday, netTimeout, sortCompare } from '../core/util.js';
import { _rowsPaged, ctxEpoch, ctxStale, idEq, mergeCore, pendHas, pendMark, pushDirty,
         schedulePush, tombInherit, tombKill } from '../core/sync.js';
import { MIRROR, mirrorSave } from '../core/mirror.js';
import { logAction } from '../core/log.js';
import { gauthUser } from '../core/gauth.js';
import { esc, pullRender } from '../core/ui.js';
import { bar } from '../core/chart.js';
import { hebDate, hebMonthNames, hebToGreg, hebYearLabelFull } from '../core/hebrew.js';
import { ARCH_FIRST, EPS, GREG_MONTHS, KV_TABLE, K_CAT_SELF, MSG_CLOSER, MSG_DEDUCT,
         MSG_LEFT_SUM, MSG_OPENER, MSG_PART_CARRY, MSG_PART_MONTH, MSG_SUM_OTHERS,
         MSG_SUM_SELF, PUSH_TABLES, TABLES } from './constants.js';
import { S, shell, view } from './state.js';
import { icon } from './icons.js';

// ── ליבת החישוב ──
// אין .rpc וקריאה למסד — חישוב בשרת שובר אופליין.
// שתי היתרות מעבירות זכות וחובה; הפלעדזש מתאפס בראש השנה העברית והחומש אינו מתאפס.
var K_CHUMASH_RATE = 0.2;

function kSum(a) { var s = 0, i; for (i = 0; i < a.length; i++) s += a[i]; return s; }

function kLive(rows) { return rows.filter(function (r) { return !r.deleted; }); }

function kIncome(rows) {
  return kSum(kLive(rows).filter(function (r) { return r.type === 'income'; })
    .map(function (r) { return +r.amount || 0; }));
}

function kTzedakah(rows) {
  return kSum(kLive(rows).filter(function (r) { return r.type === 'tzedakah'; })
    .map(function (r) { return +r.amount || 0; }));
}

function kChumash(income) { return income * K_CHUMASH_RATE; }

function kSelfPct(rows) {
  var tz = kTzedakah(rows);
  if (!tz) return 0;
  var self = kSum(kLive(rows).filter(function (r) {
    return r.type === 'tzedakah' && r.category === K_CAT_SELF;
  }).map(function (r) { return +r.amount || 0; }));
  return self / tz * 100;
}

// חודש בודד אינו יודע מה קדם לו — שתי היתרות מצטברות לאורך כל החודשים.
// היתרה עוברת הלאה תמיד, בשני החישובים — אין תנאי שעוצר אותה בחודש כלשהו.
function kChain(months, opts) {
  var pledgeOf = opts.pledgeOf;
  var balance = opts.opening || 0;
  var pBalance = 0;
  var prevYear = null;
  var out = [], i, m;
  for (i = 0; i < months.length; i++) {
    m = months[i];
    var income = kIncome(m.rows);
    var tzedakah = kTzedakah(m.rows);
    var chumash = kChumash(income);
    var pledge = pledgeOf(m.year);
    // יתרה חיובית היא זכות ומקטינה את החובה, ושלילית היא חוב ומגדילה אותה.
    var prevBalance = balance;
    var chumashCarry = -prevBalance;
    var chumashDue = chumash + chumashCarry;
    var chumashLeft = chumashDue - tzedakah;
    balance = -chumashLeft;

    // אותה צורה כחומש, בשני הבדלים: היתרה מתאפסת בראש השנה, והסכום החודשי נקבע פעם בשנה.
    var yearTurn = prevYear !== null && String(m.year) !== prevYear;
    var pledgeOpen = yearTurn ? 0 : pBalance;
    var pledgeCarry = -pledgeOpen;
    var pledgeDue = pledge + pledgeCarry;
    var pledgeLeft = pledgeDue - tzedakah;
    pBalance = -pledgeLeft;
    prevYear = String(m.year);

    out.push({ key: m.key, year: m.year, income: income, tzedakah: tzedakah,
               chumash: chumash, pledge: pledge, prevBalance: prevBalance,
               balance: balance, chumashCarry: chumashCarry, chumashDue: chumashDue,
               chumashLeft: chumashLeft, pledgeOpen: pledgeOpen,
               pledgeBalance: -pledgeLeft, pledgeCarry: pledgeCarry,
               pledgeDue: pledgeDue, pledgeLeft: pledgeLeft,
               selfPct: kSelfPct(m.rows) });
  }
  return out;
}

function kTableMeta(t) {
  var i;
  for (i = 0; i < TABLES.length; i++) if (TABLES[i].t === t) return TABLES[i];
  return { t: t, key: 'client_id' };
}

// המפתח נגזר מהמטא — טבלת ההגדרות ממופתחת ב-key, ומפתח מוקלד היה מסמן שורה שהמיזוג אינו מוצא.
function kPendKey(t, r) { return kPendKeyOf(t, r && r[kTableMeta(t).key]); }

// ההגדרות מסומנות setting:<מפתח> בלי שם הטבלה — זה הסימון המשותף, ולא מה שנבדל.
function kPendKeyOf(t, k) { return (t === KV_TABLE ? 'setting' : t) + ':' + k; }

function kStripRows(t, rows) { return rows; }

// ── משיכה, מיזוג ודחיפה ──
// כשל מחזיר «אין ראיה» — מיזוג מול מערך ריק מוחק את מה שלא הספיק לעלות.
// בעמודים — בקשה אחת נחתכת בשקט בתקרת השורות, והמשיכה המלאה היא שמתירה להחיות שורה שלא עלתה (`full`).
function pullTable(t) {
  return _rowsPaged(function () { return S.sb.from(t).select('*'); }, kTableMeta(t).key, null).then(function (rows) {
    return rows ? { ok: true, rows: rows } : { ok: false, rows: [] };
  }, function () { return { ok: false, rows: [] }; });
}

function mergeTable(t, remote) {
  var m = kTableMeta(t);
  var merged = mergeCore(MIRROR[t] || [], remote, { key: m.key, isPending: function (k) {
    return pendHas(kPendKeyOf(t, k));
  }, pendKey: function (k) { return kPendKeyOf(t, k); }, full: true });
  MIRROR[t] = merged;
  mirrorSave(t);
  return merged;
}

function kSyncPull() {
  if (!S.sb) return Promise.resolve(false);
  if (S._syncBusy) return Promise.resolve(false);
  S._syncBusy = true;
  var ep = ctxEpoch();
  return Promise.all(PUSH_TABLES.map(pullTable)).then(function (res) {
    if (ctxStale(ep)) return false;
    var any = false, i;
    for (i = 0; i < PUSH_TABLES.length; i++) {
      if (!res[i].ok) continue;
      any = true;
      mergeTable(PUSH_TABLES[i], res[i].rows);
    }
    if (any && !S._kPullLogged) { S._kPullLogged = true; kSyncLog('pull', null, null); }
    return any;
  }).then(function (any) {
    S._syncBusy = false;
    // הציור שאחרי משיכה עובר בשומר — כמו בשאר האפליקציות; ההזנה בחלון דו-שיח, והשומר דוחה את הציור כשהוא פתוח
    if (any) pullRender(shell.kRender);
    return any;
  }, function (e) {
    S._syncBusy = false;
    console.error('[sync] משיכה נכשלה', e);
    return false;
  });
}

// אין לרשום כל מחזור סנכרון — הבדיקה המחזורית רצה כל שלוש שניות, ו-sh_sync_log היא insert בלבד ואי-אפשר לדלל אותה.
// אין כניסה — user_name נרשם null, והמכשיר הוא שמזהה את הרישום.
function kSyncLog(action, key, recordCount, details) {
  try { logAction(action, key, recordCount, details); } catch (e) { }
}

function kSyncNow() {
  return kSyncPull().then(function () { return pushDirty(); })
    .then(function (r) { if (r && r.n) kSyncLog('push', null, r.n); return r; });
}

function pushSoon() { schedulePush(); }

var kQ = function (s) { return document.querySelector(s); };

// מפריד אלפים, ו-₪ אחרי המספר עם רווח.
var NUM_FMT = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });

function money(n) { return NUM_FMT.format(Math.round(n)) + ' ₪'; }

// הוראות הקבע בסדר שנגרר בהגדרות (sort של ההוראה), ובלי סדר — בסוף, לפי א״ב.
function orderRank(o) { return o && o.sort != null ? +o.sort : 1e9; }
function kSortOrders(list) {
  return list.slice().sort(function (a, b) {
    return orderRank(a) - orderRank(b) || sortCompare(String(a.name || ''), String(b.name || '')) || String(a.client_id).localeCompare(String(b.client_id));
  });
}

// הוראות הקבע בתחתית — בסדר שבהגדרות; ומעליהן התאריכים מהחדש לישן ובתוך תאריך סדר הא״ב — ואין קיבוץ לפי סוג.
function kSortEntries(list) {
  return list.slice().sort(function (a, b) {
    var sa = a.source === 'standing' ? 1 : 0, sb = b.source === 'standing' ? 1 : 0;
    if (sa !== sb) return sa - sb;
    if (sa) {
      var r = orderRank(orderById(a.order_id)) - orderRank(orderById(b.order_id));
      if (r !== 0) return r;
      var nm = sortCompare(String(a.description || ''), String(b.description || ''));
      return nm !== 0 ? nm : String(a.client_id).localeCompare(String(b.client_id));
    }
    var d = String(b.entry_date || '').localeCompare(String(a.entry_date || ''));
    if (d !== 0) return d;
    var n = sortCompare(String(a.description || ''), String(b.description || ''));
    return n !== 0 ? n : String(a.client_id).localeCompare(String(b.client_id));
  });
}

// מפתח החודש «YYYY-MM» — הסדר הלקסיקוגרפי הוא סדר הזמן.
function kSortMonthKeys(list) { return list.slice().sort(); }

// השנה הקרובה ראשונה.
function kSortYears(list) { return list.slice().sort(function (a, b) { return b - a; }); }

// השנה הראשונה ראשונה — ממנה נקראת יתרת הפתיחה.
function kSortPledges(list) {
  return list.slice().sort(function (a, b) { return a.pledge_heb_year - b.pledge_heb_year; });
}

// לפי הסדר שנגרר בהגדרות.
function kSortLookups(list) {
  return list.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
}

// הנפוץ ראשון, ובשוויון — א״ב.
function kSortDescriptions(list, counts) {
  return list.slice().sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
}

// ── התקופה ──
// המפתח YYYY-NN מרופד לשתי ספרות — בלי הריפוד ההשוואה הלקסיקוגרפית מסדרת את החודש העשירי לפני השני.
function kPad2(n) { return (n < 10 ? '0' : '') + n; }

// העוגן בצהריים מקומיים — חצות נופל ליום הקודם במעבר לשעון חורף.
function kHeb(iso) {
  var h;
  if (!iso) return null;
  try { h = hebDate(dayNoon(String(iso))); } catch (e) { return null; }
  return (h && h.ok) ? h : null;
}

function yearOf(iso) { var h = kHeb(iso); return h ? String(h.year) : ''; }

function monthKeyOf(iso) {
  var h = kHeb(iso);
  return h ? yearOf(iso) + '-' + kPad2(h.monthIndex + 1) : '';
}

function keyYear(k) { return String(k || '').slice(0, 4); }

function keyOrdinal(k) { return +String(k || '').slice(5) || 0; }

// התווית מטבלת השמות של אותה שנה — שנה מעוברת נושאת אדר א ואדר ב נפרדים, ומיפוי שקורס אותם מאחד כ-60 יום.
function monthLabel(k) {
  var y = +keyYear(k), i = keyOrdinal(k) - 1, names;
  if (!y || i < 0) return '';
  try { names = hebMonthNames(y); } catch (e) { return ''; }
  return names[i] || '';
}

// ראש החודש — מהמנוע שבליבה, שממפה עברי ללועזי; המפתח נושא את מספר החודש מתשרי, ומנוע בלי ראיה על השנה מחזיר ריק.
function monthStart(k) {
  var g = hebToGreg(+keyYear(k), keyOrdinal(k) - 1, 1);
  return g ? dayIso(g) : '';
}

// חודש ריק הוא חודש — דילוג עליו מסתיר מהמשתמש לאן הגיע.
function prevMonthOf(k) {
  var s = monthStart(k);
  return s ? monthByKey(monthKeyOf(dayAdd(s, -1))) : null;
}

function nextMonthOf(k) {
  var s = monthStart(k);
  return s ? monthByKey(monthKeyOf(dayAdd(s, 31))) : null;
}

function monthByKey(k) {
  var y = +keyYear(k), ord = keyOrdinal(k);
  if (!y || !ord) return null;
  return { key: String(k), year: String(y), ordinal: ord,
           name: monthLabel(k), start: monthStart(k) };
}

// החודש הנוכחי נכנס תמיד — בלעדיו התקנה טרייה נפתחת למסך שלד.
// withView מוצהר בכל קריאה — הארכיון אינו צריך את החודש שמוצג, וניווט לחודש ריק היה מוסיף אותו לארכיון.
function monthsWithData(withView) {
  var seen = {}, out = [], l, i, k;
  l = kLive(MIRROR.k_entries);
  for (i = 0; i < l.length; i++) { k = monthKeyOf(l[i].entry_date); if (k) seen[k] = true; }
  l = kLive(MIRROR.k_so_instances);
  for (i = 0; i < l.length; i++) { k = String(l[i].due_heb_month || ''); if (k) seen[k] = true; }
  k = nowMonthKey();
  if (k) seen[k] = true;
  // החודש שמוצג נכנס לשרשרת — אחרת חודש מחוץ לטווח נפתח באפסים גם כשלשנה שלו יש יעד.
  if (withView && view.monthKey) seen[view.monthKey] = true;
  for (i in seen) if (Object.prototype.hasOwnProperty.call(seen, i)) out.push(i);
  return kSortMonthKeys(out);
}

// השרשרת רצה על כל חודש שבטווח — חודש ריק צורך את העודף שנשאר מקודמו.
// התקרה חמישים שנה — מפתח פגום היה פותח לולאה בלי סוף.
function monthsSorted(withView) {
  var have = monthsWithData(withView), out = [], k, last, n, guard = 0;
  if (!have.length) return out;
  k = have[0]; last = have[have.length - 1];
  while (k && k <= last && guard++ < 650) {
    out.push(monthByKey(k));
    n = nextMonthOf(k);
    k = n ? n.key : '';
  }
  return out;
}

function entriesOfMonth(k) {
  return kLive(MIRROR.k_entries).filter(function (r) { return monthKeyOf(r.entry_date) === k; });
}

// מופע ממתין נספר בצדקה מיד — אחרת ה«חסר» שגוי מתחילת החודש ועד יום החיוב.
function instancesOfMonth(k) {
  return kLive(MIRROR.k_so_instances).filter(function (r) { return String(r.due_heb_month || '') === k; });
}

// הוראה נספרת גם בלי מופע שמור — המופע נכתב רק עד החודש הנוכחי, וכתיבה בניווט הייתה יוצרת שורות לעתיד.
// החיוב לועזי: בחודש עברי נופלים החיובים של החודשים הלועזיים שתאריכם בתוכו — אחד, שניים או אף אחד.
// הוראה שכבר יש לה מופע לאותו חודש לועזי אינה נוספת שוב.
function orderRowsPending(k) {
  var os = ordersLive(), have = instancesOfMonth(k), out = [], gms = gmsOfHebMonth(k), i, j, g, o, d, dup;
  for (i = 0; i < os.length; i++) {
    o = os[i];
    for (g = 0; g < gms.length; g++) {
      if (!orderAppliesTo(o, gms[g])) continue;
      d = soDate(gms[g], o);
      if (monthKeyOf(d) !== k) continue;
      dup = false;
      for (j = 0; j < have.length; j++)
        if (idEq(have[j].standing_order_client_id, o.client_id) && String(have[j].due_month || '') === gms[g]) { dup = true; break; }
      if (dup) continue;
      out.push({ client_id: o.client_id + ':' + gms[g], order_id: o.client_id, type: 'tzedakah',
                 amount: +o.amount || 0, description: o.name, entry_date: d,
                 category: o.category, method: o.method,
                 source: 'standing', deleted: false });
    }
  }
  return out;
}

function instanceRows(k) {
  return instancesOfMonth(k).map(function (r) {
    var o2 = orderById(r.standing_order_client_id);
    return { client_id: r.client_id, order_id: o2 ? o2.client_id : '', type: 'tzedakah',
             amount: +r.amount || 0,
             description: o2 ? o2.name : '', entry_date: soDate(r.due_month, o2),
             category: o2 ? o2.category : '', method: o2 ? o2.method : '',
             source: 'standing', deleted: false };
  }).concat(orderRowsPending(k));
}

function monthRows(k) { return entriesOfMonth(k).concat(instanceRows(k)); }

// שנה בלי שורה היא אפס ולא כשל — התקנה טרייה אינה נושאת אף שורה.
function pledgeOfYear(y) {
  var l = kLive(MIRROR.k_pledges), i;
  for (i = 0; i < l.length; i++) if (l[i].pledge_heb_year === Number(y)) return +l[i].pledge || 0;
  return 0;
}

function openingBalance() {
  var l = kSortPledges(kLive(MIRROR.k_pledges));
  return l.length ? (+l[0].chumash_opening_balance || 0) : 0;
}

// החודש הנוכחי הוא הגבול שמעבר לו הפלעדזש אינו נושא יתרה — חודש שלא נסגר אין לו מה להוריש.
function nowMonthKey() { return monthKeyOf(dayToday()); }

function chainAll(withView) {
  var ms = monthsSorted(withView).map(function (m) {
    return { key: m.key, year: m.year, rows: monthRows(m.key) };
  });
  return kChain(ms, { pledgeOf: pledgeOfYear, opening: openingBalance() });
}

function chainOf(k, withView) {
  var c = chainAll(withView), i;
  for (i = 0; i < c.length; i++) if (idEq(c[i].key, k)) return c[i];
  return null;
}

// ── הוראות קבע ──
function ordersLive() {
  return kSortOrders(kLive(MIRROR.k_standing_orders).filter(function (o) { return o.active !== false; }));
}

function orderById(id) {
  var l = kLive(MIRROR.k_standing_orders), i;
  for (i = 0; i < l.length; i++) if (idEq(l[i].client_id, id)) return l[i];
  return null;
}

// ── החודש הלועזי של הוראת הקבע ──
// «YYYY-MM» — ההשוואה לקסיקוגרפית, כמו במפתח העברי.
function gmOf(iso) { return String(iso || '').slice(0, 7); }

function gmShift(gm, n) {
  var y = +String(gm).slice(0, 4), m = +String(gm).slice(5, 7) - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return y + '-' + kPad2(m + 1);
}

function gmDays(gm) { return new Date(Date.UTC(+String(gm).slice(0, 4), +String(gm).slice(5, 7), 0)).getUTCDate(); }

function gmLabel(gm) { return GREG_MONTHS[+String(gm).slice(5, 7) - 1] + ' ' + String(gm).slice(0, 4); }

// החודשים הלועזיים שנוגעים בחודש העברי — מראש החודש ועד יומו האחרון; שניים לכל היותר.
function gmsOfHebMonth(k) {
  var s = monthStart(k), n = nextMonthOf(k), e = n ? dayAdd(n.start, -1) : '';
  if (!s || !e) return [];
  return gmOf(s) === gmOf(e) ? [gmOf(s)] : [gmOf(s), gmOf(e)];
}

// התוקף — חודשים לועזיים (valid_from_month · valid_to_month); עריכה מחודש מאוחר פותחת גרסה, והישנה נגמרת בחודש שלפניו.
function orderAppliesTo(o, gm) {
  if (!gm) return false;
  if (o.valid_from_month && gm < o.valid_from_month) return false;
  if (o.valid_to_month && gm > o.valid_to_month) return false;
  return true;
}

// day_of_month — יום בחודש הלועזי; בחודש קצר ממנו — היום האחרון של החודש.
function soDate(gm, o) {
  if (!gm) return '';
  var d = Math.min(gmDays(gm), Math.max(1, +(o && o.day_of_month) || 1));
  return gm + '-' + kPad2(d);
}

// פעם אחת לכל צמד הוראה וחודש לועזי — ריצה שנייה אינה משנה דבר.
// המזהה נגזר מהצמד — שני מכשירים שעולים יחד כותבים את אותה שורה ולא שתיים; החודש העברי — של תאריך החיוב.
function soEnsureInstances(gm) {
  var made = [], os = ordersLive(), have = kLive(MIRROR.k_so_instances), i, o, d, k, has;
  for (i = 0; i < os.length; i++) {
    o = os[i];
    if (!orderAppliesTo(o, gm)) continue;
    d = soDate(gm, o); k = monthKeyOf(d);
    if (!k || k < ARCH_FIRST) continue;
    has = have.some(function (x) {
      return idEq(x.standing_order_client_id, o.client_id) && String(x.due_month || '') === gm;
    });
    if (has) continue;
    made.push({ client_id: o.client_id + ':' + gm, standing_order_client_id: o.client_id,
                due_month: gm, due_heb_month: k, amount: +o.amount || 0,
                updated_at: Date.now(), deleted: false });
  }
  return made;
}

// הכתיבה נגזרת מהשעון ולא מהחודש שמוצג — ניווט שכותב מופעים יוצר שורות שאיש לא ביקש.
// מהחודש הלועזי של ראש ARCH_FIRST ועד החודש הלועזי של היום; חודש עבר שהמכשיר לא עלה בו מקבל מופעים למפרע.
function soEnsureThroughNow() {
  var g = gmOf(monthStart(ARCH_FIRST)), now = gmOf(dayToday()), made = [], guard = 0;
  while (g && now && g <= now && guard++ < 650) {
    made = made.concat(soEnsureInstances(g));
    g = gmShift(g, 1);
  }
  return made;
}

// לפני יום החיוב המופע הוא צפי — נספר בחישוב ומסומן ככזה, גם בחודש הנוכחי.
function soIsForecast(r) {
  return r.source === 'standing' && String(r.entry_date || '') > dayToday();
}

// ── רינדור ──
// שתי השורות נצמדות לתחתית המסך ולא לסוף התוכן.
// אין כפתור חזרה — הגישה לשלושת המסכים היא משורת הניווט.
function footHTML() {
  return '<div class="foot">' +
    '<div class="closer">' + esc(MSG_CLOSER) + '</div>' +
    '<div class="opener">' + esc(MSG_OPENER) + '</div></div>';
}

// הלוגו הוא הנכס שהמחולל מייצר — ציור שני של המאסטר היה מקור אמת שני.
// טווח התאריכים הלועזי נגזר מראש החודש ומראש הבא, בצורה יום.חודש.
function gregShort(iso) {
  var t = String(iso || '');
  return t ? (+t.slice(8, 10)) + '.' + (+t.slice(5, 7)) : '';
}

function monthGreg(k) {
  var a = monthStart(k), nx = nextMonthOf(k), b = nx ? monthStart(nx.key) : '';
  if (!a) return '';
  return gregShort(a) + ' – ' + (b ? gregShort(dayAdd(b, -1)) : '');
}

// תווית השנה מהמנוע המשותף — צורה שנייה כאן הייתה מקור אמת שני לתצוגה.
function monthTitle(m) {
  return m.name + ' ' + hebYearLabelFull(m.year);
}

// הציורים מוטמעים בקוד ולא בקבצים — הם נצבעים מאסימוני הערכה, וקובץ חיצוני אינו יורש משתני CSS.
// והם בקוד ולא ב-DOM — הקליפה נושאת מבנה בלבד, ונכס שנקרא מה-DOM אינו נראה לסורק.
var K_ASSETS = {
  'asset-kupa': `<svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<g stroke="var(--purple-6)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
<rect x="34" y="204" width="172" height="18" rx="5" fill="var(--purple-4)"/>
<rect x="44" y="40" width="152" height="166" rx="10" fill="var(--purple-3)"/>
<rect x="86" y="30" width="68" height="14" rx="7" fill="var(--purple-7)"/>
<rect x="70" y="96" width="100" height="70" rx="10" fill="var(--peach-1)"/>
</g>
<text x="120" y="144" text-anchor="middle" font-size="36" font-weight="500"
      fill="var(--purple-7)">צדקה</text>
</svg>`,
  'asset-wallet': `<svg viewBox="0 0 300 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<g stroke="var(--purple-6)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
<rect x="34" y="56" width="232" height="150" rx="18" fill="var(--purple-5)"/>
<rect x="46" y="66" width="208" height="26" rx="8" fill="var(--purple-7)"/>
<path d="M92 70 h116 v22 h-116 z" fill="var(--peach-1)"/>
<path d="M104 81 h92" fill="none" stroke="var(--peach-2)" stroke-width="4"/>
<rect x="34" y="84" width="232" height="122" rx="18" fill="var(--purple-3)"/>
<rect x="44" y="94" width="212" height="102" rx="12" fill="none"
      stroke="var(--purple-2)" stroke-width="3" stroke-dasharray="7 6"/>
<rect x="58" y="118" width="88" height="56" rx="8" fill="var(--purple-2)"/>
<rect x="58" y="118" width="88" height="14" rx="6" fill="var(--peach-2)"/>
<circle cx="222" cy="146" r="13" fill="var(--peach-2)"/>
<circle cx="217" cy="141" r="3.5" fill="var(--peach-1)" stroke="none"/>
</g>
</svg>`
};

function assetIcon(id) {
  if (!K_ASSETS[id]) { console.error('[ui] אין ציור בשם', id); return ''; }
  return K_ASSETS[id];
}

// שורת הוראת קבע נפתחת בעורך ההוראה ולא בעורך התנועה — אין לה שורה ב-k_entries, והעורך היה מוצא ריק.
function detailRowHTML(r) {
  var isInc = r.type === 'income';
  var so = r.source === 'standing';
  // ניכוי הוצאה — הכנסה בסכום שלילי; התגית והמינוס מבדילים אותה מהכנסה.
  var ded = isInc && !so && +r.amount < 0;
  // החלק (הכנסות · צדקה · הוראות קבע) כבר אומר את הסוג — מתחת לשם רק מה שמבדיל: ניכוי, אומת
  var tag = ded ? MSG_DEDUCT : (!isInc && !so && r.verified ? 'אומת' : '');
  // מופע הוראת קבע אינו נערך מהפירוט — ההוראה נערכת בהגדרות בלבד, ועריכה ממופע של גרסה ישנה פתחה ענף שני.
  return (so ? '<li' + (soIsForecast(r) ? ' class="pend"' : '')
             : '<li data-act="entry-menu" data-id="' + esc(r.client_id) + '"') + '>' +
         '<span class="det-ic">' + icon(isInc && !so ? 'wallet' : 'coins') + '</span>' +
         '<span class="nm">' + esc(r.description || '') + (tag ? '<small>' + esc(tag) + '</small>' : '') + '</span>' +
         '<span class="amt">' + (ded ? signed(r.amount) : money(r.amount)) + '</span></li>';
}

// סכום שעוד חייבים נכתב בלי סימן, והמינוס שמור ליתרת זכות ולניכוי הוצאה.
// מינוס טיפוגרפי ולא מקף — המקף נקרא כחלק מהמילה שלפניו; והעטיפה ב-ltr מונעת מהאלגוריתם הדו-כיווני להעיף את הסימן לקצה השורה.
function signed(n) {
  // Math.round(-0.2) הוא -0, שאינו קטן מאפס — בלי האיפוס המעצב מדפיס «-0 ₪», שנקרא כחוב של כלום.
  var v = Math.round(n) || 0;
  return '<span class="ltr">' + esc(v < 0 ? '−' + money(-v) : money(v)) + '</span>';
}

// חודש בלי צדקה מציג אפס בשני האחוזים — אחוז מתוך אפס אינו חלוקה.
// המשלים נגזר מהמעוגל — שני עיגולים נפרדים נותנים 99 או 101.
function splitHTML(c) {
  var tz = c.tzedakah || 0;
  var self = tz > EPS ? Math.round(c.selfPct || 0) : 0;
  return '<span>' + esc(MSG_SUM_SELF + (tz > EPS ? self : 0) + '%') + '</span>' +
         '<span>' + esc(MSG_SUM_OTHERS + (tz > EPS ? 100 - self : 0) + '%') + '</span>';
}

// חובה שאינה חיובית היא פס מלא — אין מה להשלים, וחלוקה בה הייתה אינסוף.
function compPct(given, due) {
  if (due <= EPS) return 100;
  return Math.min(100, Math.max(0, given / due * 100));
}

// המסגרת עולה כשהיתרה בזכות ולא כשהחובה אפס — אפס מתוך אפס אינו עודף.
function compCardHTML(title, tone, due, ofMonth, ofCarry, given, after) {
  return '<div class="card comp' + (tone ? ' ' + tone : '') +
    (after > EPS ? ' plus' : '') + '">' +
    '<h2><i class="comp-dot" aria-hidden="true"></i>' + esc(title) +
    '<span class="st">' + esc(MSG_LEFT_SUM) + signed(due - given) + '</span></h2>' +
    '<div class="comp-meter">' + bar(compPct(given, due).toFixed(1), tone) + '</div>' +
    '<div class="crow"><div class="big">' + signed(due) + '</div>' +
    '<div class="parts">' +
    '<span>' + esc(MSG_PART_MONTH) + signed(ofMonth) + '</span>' +
    '<span>' + esc(MSG_PART_CARRY) + signed(ofCarry) + '</span>' +
    '</div></div></div>';
}

// ── הכתיבה ──
function localPut(table, row) {
  var l = MIRROR[table], k = kTableMeta(table).key, i;
  for (i = 0; i < l.length; i++) if (idEq(l[i][k], row[k])) { l[i] = row; break; }
  if (i === l.length) l.push(row);
  mirrorSave(table);
  // מפתח אחד — קריאה בשני ארגומנטים מסמנת את שם הטבלה ולא את השורה.
  pendMark(kPendKey(table, row));
}

// זוג שחי בסכימה וחסר כאן נשאר יתום אחרי מחיקת האב.
// אין בן לשני אבות — התקופה נגזרת ואינה טבלה, ולכן אין סדר הכרעה להצהיר.
var K_CHILDREN = {
  k_standing_orders: [{ table: 'k_so_instances', fk: 'standing_order_client_id' }],
  k_so_instances:    [{ table: 'k_entries',      fk: 'so_instance_client_id' }]
};

// כל מחיקה רכה עוברת כאן — מחיקה באתר הקריאה משאירה בן יתום, והוא נספר בסיכום.
function kKill(table, row) {
  localPut(table, tombKill(row));
  var kids = K_CHILDREN[table] || [], i, j, list, kid;
  for (i = 0; i < kids.length; i++) {
    list = kLive(MIRROR[kids[i].table] || []);
    for (j = 0; j < list.length; j++) {
      kid = list[j];
      if (!idEq(kid[kids[i].fk], row.client_id)) continue;
      localPut(kids[i].table, tombInherit(row, kid));
    }
  }
  return row;
}

// ── הגהה ──
// שורה לכל חודש שאושר (`k_proofs`, המזהה — החודש); האישור תקף כל עוד לא נרשם, נערך או נמחק בחודש דבר אחרי חותמתו —
// נגזר מהחותמות שבמראה ואינו נשמר, ולכן גם בלי רשת. ממתין — חודש שהסתיים, מ-ARCH_FIRST, בלי אישור תקף.
function proofOf(k) {
  return kLive(MIRROR.k_proofs || []).filter(function (r) { return r.heb_month === k; })[0] || null;
}
function monthTouched(k) {
  var t = 0;
  (MIRROR.k_entries || []).forEach(function (r) { if (monthKeyOf(r.entry_date) === k) t = Math.max(t, +r.updated_at || 0); });
  (MIRROR.k_so_instances || []).forEach(function (r) { if (String(r.due_heb_month || '') === k) t = Math.max(t, +r.updated_at || 0); });
  return t;
}
function proofValid(k) { var p = proofOf(k); return !!p && +p.updated_at >= monthTouched(k); }
function proofDue(k) { var now = nowMonthKey(); return !!k && k >= ARCH_FIRST && !!now && k < now; }
function proofPending() {
  return monthsSorted(false).filter(function (m) { return proofDue(m.key) && !proofValid(m.key); });
}
function proofMark(k) {
  var u = gauthUser();
  localPut('k_proofs', { client_id: k, heb_month: k, checked_by: u ? u.full_name || u.login : null,
                         updated_at: Date.now(), deleted: false, deleted_at: null, deleted_by: null });
  pushSoon();
}

// ── משותף למסכים ──
function tabHeadHTML(lab) {
  return '<div class="mrow"><span class="mid"><span class="mname">' +
         esc(lab) + '</span></span></div>';
}

function lookupRows(kind) {
  return kSortLookups(kLive(MIRROR.k_lookups).filter(function (r) { return r.kind === kind; }));
}

export { assetIcon, chainOf, compCardHTML, compPct,
         detailRowHTML, footHTML, kHeb, kIncome, kKill, kLive,
         kPendKey, kPendKeyOf, kQ, kSortDescriptions, kSortEntries, kSortLookups,
         kSortMonthKeys, kSortPledges, kSortYears, kStripRows, kSyncNow, kSyncPull,
         kTableMeta, localPut, lookupRows, money, monthByKey, monthGreg, monthKeyOf,
         monthRows, monthTitle, monthsSorted, nextMonthOf, nowMonthKey, orderById,
         ordersLive, pledgeOfYear, prevMonthOf, pushSoon, signed, soEnsureThroughNow, gmOf, gmShift, gmLabel,
         splitHTML, kTzedakah, tabHeadHTML, proofDue, proofMark, proofOf, proofPending, proofValid };
