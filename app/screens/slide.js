// app/screens/slide.js — מסך אישור המטבע
import { newClientId } from '../../core/sync.js';
import { esc, uiHold, uiNoDialog } from '../../core/ui.js';
import { CAT_LIST, MSG_SLIDE_KUPA, MSG_SLIDE_WALLET } from '../constants.js';
import { shell, view } from '../state.js';
import { assetIcon, localPut, money, monthKeyOf, pushSoon, signed } from '../domain.js';

// שחרור מעל היעד מאשר ושחרור בצד מחזיר את המטבע — האישור הוא התנועה עצמה, ואין כפתור אישור שני.
var COIN = { el: null, tgt: null, dx: 0, dy: 0, over: false, on: false, pid: null };

function slideScreenHTML() {
  var isInc = view.flow === 'income';
  return '<div class="slide" id="slide">' +
    '<button class="back bk" data-act="flow-back" aria-label="חזרה">›</button>' +
    '<div class="ttl">' + esc(isInc ? MSG_SLIDE_WALLET : MSG_SLIDE_KUPA) + '</div>' +
    (isInc ? '' : catSegHTML(view.draft.category, 'slide-cat')) +
    '<div class="target ' + (isInc ? 'wide' : 'narrow') + '" id="slide-target">' +
    assetIcon(isInc ? 'asset-wallet' : 'asset-kupa') + '</div>' +
    '<div class="coin" id="coin" data-coin><span class="ring"></span>' +
    (view.draft.amount < 0 ? signed(view.draft.amount) : money(view.draft.amount)) + '</div></div>';
}

// לאחרים או אישי — על מסך המטבע ובעריכה; מסומן במקום, והמטבע אינו זז
function catSegHTML(cur, id) {
  return '<div class="det-seg slide-cat"' + (id ? ' id="' + id + '"' : '') + ' role="radiogroup" aria-label="קטגוריה">' + CAT_LIST.map(function (x) {
    var on = x === cur;
    return '<button type="button" role="radio" aria-checked="' + on + '" class="' + (on ? 'on' : '') + '" data-act="coin-cat" data-id="' + esc(x) + '">' + esc(x) + '</button>';
  }).join('') + '</div>';
}
function coinCat(el) {
  var h = document.getElementById('f-cat');
  if (h) h.value = el.dataset.id; else view.draft.category = el.dataset.id;
  el.parentElement.querySelectorAll('button').forEach(function (b) { var on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
}

var COIN_R = 65; // חצי הרוחב של .coin
// המטבע מתחיל מעל היעד — הוא נופל לתוכו, וגרירה כלפי מעלה אינה תנועה שמישהו מצפה לה.
function coinHome() {
  var b = COIN.tgt.getBoundingClientRect();
  return { x: window.innerWidth / 2 - COIN_R, y: Math.max(0, b.top - 2 * COIN_R - 40) };
}

// המיקום נכתב למשתני CSS — הכלל של .coin קורא אותם.
function coinAt(p) {
  COIN.el.style.setProperty('--x', p.x + 'px');
  COIN.el.style.setProperty('--y', p.y + 'px');
}

function coinWire() {
  var c = document.getElementById('coin'), t = document.getElementById('slide-target');
  if (!c || !t) { uiNoDialog('coinWire', 'coin'); return; }
  COIN.el = c; COIN.tgt = t; COIN.on = false;
  var h = coinHome(), s = document.getElementById('slide-cat');
  coinAt(h);
  // הבורר — באמצע הרווח שבין הכותרת למטבע
  if (s) s.style.setProperty('--y', (document.querySelector('.slide .ttl').getBoundingClientRect().bottom + h.y) / 2 + 'px');
}

// הערך המוחזר עוצר את גרירת הרשימה — אירוע של המטבע אינו ממשיך אליה.
function coinDown(e) {
  var c = COIN.el;
  if (!c || !e.target.closest || e.target.closest('[data-coin]') !== c) return false;
  var r = c.getBoundingClientRect();
  COIN.on = true; COIN.pid = e.pointerId;
  // המטבע ביד — ציור שאחרי משיכה היה מחזיר אותו לנקודת המוצא; ההחזקה נמשכת עד סוף הבליעה
  uiHold(true);
  c.classList.remove('settle');
  COIN.dx = e.clientX - r.left; COIN.dy = e.clientY - r.top;
  c.setPointerCapture(e.pointerId);
  // בלי זה, בעכבר הלחיצה והגרירה מסמנות את הטקסט שבמטבע ובמסך (TABLE.md, «גרירה עוברת ב-Pointer Events»)
  e.preventDefault();
  return true;
}

function coinMove(e) {
  if (!COIN.on || e.pointerId !== COIN.pid) return false;
  var c = COIN.el;
  coinAt({ x: e.clientX - COIN.dx, y: e.clientY - COIN.dy });
  var over = coinOverTarget();
  if (over !== COIN.over) { COIN.over = over; c.classList.toggle('over', over); }
  return true;
}

function coinOverTarget() {
  var a = COIN.el.getBoundingClientRect(), b = COIN.tgt.getBoundingClientRect();
  var cx = a.left + a.width / 2, cy = a.top + a.height / 2;
  return cx > b.left && cx < b.right && cy > b.top - 40 && cy < b.bottom;
}

// גרירה שבוטלה חוזרת למקומה — ביטול אינו שחרור מעל היעד.
function coinUp(e) {
  if (!COIN.on || e.pointerId !== COIN.pid) return false;
  COIN.on = false;
  if (e.type !== 'pointercancel' && coinOverTarget()) coinSwallow(); else coinReturn();
  return true;
}

function coinReturn() {
  uiHold(false);
  var c = COIN.el, p = coinHome();
  c.classList.remove('over');
  c.classList.add('settle');
  coinAt(p);
}

// הצליל נוצר ב-AudioContext — אין קובץ שמע ואין טעינה מהרשת.
// שלושה נקישים קצרים בגבהים נבדלים — סינוס יחיד ארוך נשמע כצפצוף ולא כמתכת.
var COIN_TAPS = [[1850, 0], [2480, 0.07], [2130, 0.15]];

// אין מתג לחוויה החושית — החלטת מנהל; מתג שאיש אינו מציג הוא מפתח שהקוד מבקש ואינו במסד.
function sensoryFire() {
  try { if (navigator.vibrate) navigator.vibrate([18, 26, 14, 30, 22]); } catch (e) {}
  try {
    var A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    var ctx = new A(), i, j;
    for (i = 0; i < COIN_TAPS.length; i++) {
      // יחס לא שלם בין שני החלקיים — יחס שלם נשמע כתו מוזיקלי ולא כנקישת מתכת.
      for (j = 0; j < 2; j++) {
        var t0 = ctx.currentTime + COIN_TAPS[i][1];
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = COIN_TAPS[i][0] * (j ? 2.41 : 1);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(j ? 0.06 : 0.14, t0 + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0); o.stop(t0 + 0.2);
      }
    }
  } catch (e) { console.warn('[snd] הצליל לא נוצר', e); }
}

// הפטל (--rasp ו---rasp-ink) אינו ברשימה — הם שמורים לשני מקומות, וצבע שמופיע בכל מקום מפסיק להיות סימן.
var CONF_COLORS = ['--purple-3', '--peach-2', '--purple-6', '--bg', '--purple-5'];

// התפרצות ואז שקיעה: כל פתית נורה ממרכז המסך החוצה (רגע קצר, בהאטה), ומשם שוקע לאט עד התחתית —
// מתנדנד לצדדים ומתהפך כמו פתית נייר, כל אחד בקצב משלו; בתחתית הוא דוהה, והמיכל יורד אחרי האחרון.
// התנועה ב-Web Animations (element.animate) ולא בסגנון מוטבע.
var CONF_N = 120, CONF_BURST = 0.14;
function confetti() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var box = document.createElement('div');
  box.className = 'conf';
  document.body.appendChild(box);
  var W = window.innerWidth, H = window.innerHeight, x0 = W / 2, y0 = H * 0.45, last = 0;
  for (var i = 0; i < CONF_N; i++) {
    var e = document.createElement('i');
    e.style.setProperty('--cf-c', 'var(' + CONF_COLORS[i % CONF_COLORS.length] + ')');
    box.appendChild(e);
    var ang = Math.random() * Math.PI * 2, pow = 0.25 + Math.random() * 0.75;
    var bx = Math.cos(ang) * pow * W * 0.48, by = Math.sin(ang) * pow * H * 0.38 - H * 0.08;
    var fall = H - (y0 + by) + 30, sw = 14 + Math.random() * 26, side = Math.random() < 0.5 ? -1 : 1;
    var r0 = Math.random() * 360, spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540);
    var dur = 3800 + Math.random() * 2600, delay = Math.random() * 90;
    var at = function (k, dx, dy, flip, op) {
      return { offset: k, opacity: op, transform: 'translate(' + (bx + dx).toFixed(1) + 'px,' + (by + dy).toFixed(1) + 'px) rotate(' +
        (r0 + spin * k).toFixed(0) + 'deg) scaleY(' + flip + ')' };
    };
    var kf = [
      { offset: 0, opacity: 1, transform: 'translate(0,0) rotate(' + r0.toFixed(0) + 'deg) scale(.4)', easing: 'cubic-bezier(.15,.75,.3,1)' },
      at(CONF_BURST, 0, 0, 1, 1),
      at(0.35, side * sw, fall * 0.22, 0.25, 1),
      at(0.55, -side * sw, fall * 0.46, 1, 1),
      at(0.75, side * sw, fall * 0.7, 0.3, 1),
      at(0.92, -side * sw * 0.6, fall * 0.92, 1, 1),
      at(1, 0, fall, 0.5, 0)
    ];
    e.style.setProperty('--cf-x', x0 + 'px');
    e.style.setProperty('--cf-y', y0 + 'px');
    e.animate(kf, { duration: dur, delay: delay, easing: 'linear', fill: 'forwards' });
    last = Math.max(last, dur + delay);
  }
  setTimeout(function () { box.remove(); }, last + 100);
}

function coinSwallow() {
  var c = COIN.el, b = COIN.tgt.getBoundingClientRect();
  c.classList.add('settle');
  coinAt({ x: b.left + b.width / 2 - COIN_R, y: b.top });
  setTimeout(function () {
    c.classList.remove('settle', 'over');
    c.classList.add('swallow');
  }, 280);
  setTimeout(function () { sensoryFire(); confetti(); flowCommit(); uiHold(false); }, 600);
}

function flowCommit() {
  var d = view.draft, isInc = view.flow === 'income';
  var row = {
    client_id: newClientId(),
    type: isInc ? 'income' : 'tzedakah',
    amount: d.amount,
    description: d.description,
    entry_date: d.entry_date,
    method: d.method,
    category: isInc ? '' : d.category,
    source: 'manual',
    verified: false,
    so_instance_client_id: null,
    updated_at: Date.now(),
    deleted: false
  };
  localPut('k_entries', row);
  view.monthKey = monthKeyOf(row.entry_date);
  pushSoon();
  view.screen = 'done';
  view.doneInc = isInc;
  shell.kRender();
}

export { catSegHTML, coinCat, coinDown, coinMove, coinUp, coinWire, slideScreenHTML };
