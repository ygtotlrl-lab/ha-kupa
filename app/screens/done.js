// app/screens/done.js — מסך הסיום: אותו מסך כמו בסיום הרישום בשלבים (core/steps.js), והקונפטי מאחורי הכיתוב
import { esc } from '../../core/ui.js';
import { MSG_OPENER, MSG_TZ_BLESS } from '../constants.js';
import { icon } from '../icons.js';
import { view } from '../state.js';
import { amtText } from './month.js';

function doneScreenHTML() {
  var d = view.draft, inc = view.doneInc;
  return '<div class="done-bg"></div><div class="steps done"><div class="steps-pg steps-done">' +
    '<div class="steps-ok">' + icon('good') + '</div>' +
    '<h2>' + (inc ? 'ההכנסה נרשמה' : 'הצדקה נרשמה') + '</h2>' +
    '<div class="steps-big">' + esc(amtText(d.amount)) + '</div>' +
    '<p>' + esc([d.description, d.method].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="steps-ends"><button type="button" class="btn" data-act="done-again">' + (inc ? 'הכנסה נוספת' : 'צדקה נוספת') + '</button>' +
    '<button type="button" class="steps-end" data-act="done-close">סיום</button></div></div>' +
    '<div class="done-line' + (inc ? ' is-opener' : '') + '">' + esc(inc ? MSG_OPENER : MSG_TZ_BLESS) + '</div></div>';
}

export { doneScreenHTML };
