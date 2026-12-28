// app/screens/archive.js — מסך הארכיון
import { esc, openModal } from '../../core/ui.js';
import { barChart } from '../../core/chart.js';
import { hebYearLabelFull } from '../../core/hebrew.js';
import { ARCH_FIRST, MSG_ARCH_EMPTY, TABS } from '../constants.js';
import { view } from '../state.js';
import { icon } from '../icons.js';
import { chainOf, compPct, footHTML, monthGreg, monthsSorted, nowMonthKey, proofDue, proofPending, proofValid,
         tabHeadHTML } from '../domain.js';

function archMonths() {
  var now = nowMonthKey();
  return monthsSorted(false).filter(function (m) {
    return m.key >= ARCH_FIRST && (!now || m.key <= now);
  });
}

function monthBarsHTML(c, name) {
  var ch = compPct(c.tzedakah, c.chumashDue), pl = compPct(c.tzedakah, c.pledgeDue);
  return barChart([
    { lab: 'חומש',   val: ch, tgt: 100, end: '', txt: name + ' · חומש ' + Math.round(ch) + '%' },
    { lab: 'פלעדזש', val: pl, tgt: 100, end: '', txt: name + ' · פלעדזש ' + Math.round(pl) + '%' }
  ], name, true);
}

function archiveScreenHTML() {
  var ms = archMonths(), h = tabHeadHTML(TABS[2].lab);
  if (!ms.length) return h + '<div class="card"><div class="empty">' + esc(MSG_ARCH_EMPTY) +
                             '</div></div>' + footHTML();
  // ממתינים להגהה — שבב לכל חודש שהסתיים ולא אושר, מהישן לחדש; בלעדיהם — בלי הכרטיס
  var pend = proofPending();
  if (pend.length) h += '<div class="card proof-card"><h2>' + icon('good') + 'ממתינים להגהה<span class="st">' + pend.length + '</span></h2>' +
    '<div class="proof-chips">' + pend.map(function (m) {
      return '<button class="proof-chip" data-act="arch-month" data-id="' + esc(m.key) + '">' + esc(m.name) + ' ' + esc(hebYearLabelFull(m.year)) + '</button>';
    }).join('') + '</div></div>';
  var years = [], seen = {}, i;
  for (i = 0; i < ms.length; i++) if (!seen[ms[i].year]) { seen[ms[i].year] = true; years.push(ms[i].year); }
  years.reverse();
  for (i = 0; i < years.length; i++) {
    var y = years[i], open = view.archYear === y;
    h += '<div class="card"><h2 class="fold" data-act="arch-year" data-id="' + esc(y) + '">' +
         esc(hebYearLabelFull(y)) + '<span class="st">' + icon(open ? 'up' : 'down') +
         '</span></h2>';
    if (open) {
      var mine = ms.filter(function (m) { return m.year === y; }).reverse();
      h += mine.map(function (m) {
        var c = chainOf(m.key, false) || {};
        var due = proofDue(m.key) && !proofValid(m.key);
        return '<div class="amon"><button class="amn" data-act="arch-month" data-id="' +
               esc(m.key) + '">' + esc(m.name) + (due ? '<span class="proof-dot" title="טרם הגהה"></span>' : '') + '</button>' +
               monthBarsHTML(c, m.name) + '</div>';
      }).join('');
    }
    h += '</div>';
  }
  return h + footHTML();
}

// בכל כניסה לאפליקציה — כשיש חודשים שהסתיימו ולא אושרו: חלון ובו שורה לכל חודש, ולחיצה פותחת אותו
function proofAlertOpen() {
  var pend = proofPending();
  if (!pend.length || document.body.classList.contains('locked')) return false; // רישום שכבר נפתח — החלון ימתין לכניסה הבאה
  openModal('ממתינים להגהה', '<p class="proof-lead">' + (pend.length === 1 ? 'חודש אחד שהסתיים ועוד לא עבר הגהה' : pend.length + ' חודשים שהסתיימו ועוד לא עברו הגהה') + '</p>' +
    '<div class="proof-list">' + pend.map(function (m, i) {
      return '<button class="proof-row" data-act="proof-go" data-id="' + esc(m.key) + '"><span class="proof-n">' + (i + 1) + '</span>' +
             '<span class="proof-t"><b>' + esc(m.name) + ' ' + esc(hebYearLabelFull(m.year)) + '</b><small class="ltr">' + esc(monthGreg(m.key)) + '</small></span>' +
             icon('next') + '</button>';
    }).join('') + '</div>', '', icon('good'));
  return true;
}

export { archiveScreenHTML, proofAlertOpen };
