// S-M6 answer cards (v5-answer, v5-savings, v5-txns, v5-offline). The figures are the server's.
import { useState } from 'react';
import { AnswerCard, Kv, Icon, Button } from './ui.jsx';
import { rupees, dayMonth, clock, monthYear, groupInr } from './fmt.js';
import { journeyView, extraView, stepExtra } from './loanJourney.js';

/** Live (dot) / today's close / saved figures (clock, amber): an icon, never colour alone. */
export function SourceChip({ chip, t }) {
  if (!chip) return null;
  if (chip.kind === 'live')
    return (
      <span className="sv-chip is-live">
        <span className="dot" aria-hidden="true" />
        {t('answer.chipLive')}
      </span>
    );
  if (chip.kind === 'offline')
    return (
      <span className="sv-chip is-offline">
        <Icon name="offline" size={16} />
        {t('answer.chipOffline')}
      </span>
    );
  return (
    <span className={`sv-chip is-${chip.kind}`}>
      <Icon name="clock" size={16} />
      {t(chip.kind === 'snapshot' ? 'answer.chipSnapshot' : 'answer.chipSaved', { time: clock(chip.asOf) })}
    </span>
  );
}

const TxnRow = ({ x, t, lang }) => (
  <div className="sv-txn">
    <span className="sv-tile">
      <Icon name={x.kind === 'CR' ? 'loan' : 'bank'} />
    </span>
    <span className="sv-row-text">
      <span className="sv-txn-kind">{t(x.kind === 'CR' ? 'answer.txnCR' : 'answer.txnDR')}</span>
      <span className="sv-row-sub">{dayMonth(x.date, lang)}</span>
    </span>
    <span className="sv-row-value">{rupees(x.amount)}</span>
  </div>
);

/** One card. `extra` = special cards (journey, pay-extra) supplied by the caller; `actions` = text buttons. */
export function Card({ card, chip, t, lang, acctLast4, actions, extra }) {
  const head = <SourceChip chip={chip} t={t} />;
  if (extra?.[card.type]) return extra[card.type]({ card, chip: head, actions });
  switch (card.type) {
    case 'extra':
      return <ExtraCard card={card} head={head} t={t} lang={lang} actions={actions} />;
    case 'journey':
      return <JourneyCard card={card} head={head} t={t} lang={lang} actions={actions} />;
    case 'loan':
      return (
        <AnswerCard label={t('answer.loan')} chip={head} amount={rupees(card.amount ?? card.loanOutstanding)} actions={actions}>
          {card.nextDue && <Kv k={t('answer.nextDue')} v={dayMonth(card.nextDue, lang)} />}
          {card.emi != null && <Kv k={t('answer.emi')} v={rupees(card.emi)} />}
        </AnswerCard>
      );
    case 'savings':
      return (
        <AnswerCard label={t('answer.savings')} chip={head} amount={rupees(card.amount)} actions={actions}>
          {acctLast4 && <Kv k={t('answer.account')} v={<span lang="en">••{acctLast4}</span>} />}
        </AnswerCard>
      );
    case 'due':
      return (
        <AnswerCard label={t('answer.nextDue')} chip={head} amount={dayMonth(card.nextDue, lang)} actions={actions}>
          {card.emi != null && <Kv k={t('answer.emi')} v={rupees(card.emi)} />}
        </AnswerCard>
      );
    case 'interest':
      return <AnswerCard label={t('answer.rate')} chip={head} amount={`${card.rate}%`} actions={actions} />;
    case 'txns':
      return (
        <AnswerCard label={t('answer.txns')} chip={head} actions={actions} className="sv-card-list">
          {card.txns.length ? card.txns.map((x, i) => <TxnRow key={i} x={x} t={t} lang={lang} />) : <p className="muted">{t('answer.noTxns')}</p>}
        </AnswerCard>
      );
    case 'explain':
      return (
        <AnswerCard label={t('answer.loan')} chip={head} amount={rupees(card.after)} actions={actions}>
          {card.before != null && <Kv k={dayMonth(card.date, lang)} v={`${rupees(card.before)} → ${rupees(card.after)}`} />}
          <Kv k={t(card.kind === 'CR' ? 'answer.txnCR' : 'answer.txnDR')} v={rupees(card.amount)} />
        </AnswerCard>
      );
    default:
      return null;
  }
}

/** S-M13: where has my loan got to? Dots (paid / next / to go), paid vs left, next-due tile. */
export function JourneyCard({ card, head, t, lang, actions }) {
  const v = journeyView(card);
  return (
    <AnswerCard label={t('journey.label')} chip={head} actions={actions} className="sv-journey">
      {v.mode === 'dots' ? (
        <>
          <p className="sv-journey-done">{t('journey.done', { paid: v.paid, total: v.total })}</p>
          <div className="sv-dots-grid" role="img" aria-label={t('journey.done', { paid: v.paid, total: v.total })}>
            {v.rows.map((row, i) => (
              <div className="sv-dot-row" key={i}>
                {row.map((d, j) => (
                  <i key={j} className={`sv-jdot is-${d}`} />
                ))}
              </div>
            ))}
          </div>
          <div className="sv-journey-totals">
            {v.paidAmount != null && (
              <span>
                <span className="sv-row-sub">{t('journey.paid')}</span>
                <b>{rupees(v.paidAmount)}</b>
              </span>
            )}
            <span>
              <span className="sv-row-sub">{t('journey.remain')}</span>
              <b>{rupees(v.left)}</b>
            </span>
          </div>
        </>
      ) : (
        <>
          <p className="sv-amount">{rupees(v.left)}</p>
          {v.k != null && <p className="sv-journey-done">{t('journey.left', { k: v.k })}</p>}
        </>
      )}
      {card.nextDue && (
        <div className="sv-due-tile">
          <span className="sv-tile">
            <Icon name="calendar" />
          </span>
          <span className="sv-row-text">
            <span className="sv-row-sub">{t('answer.nextDue')}</span>
            <span className="sv-row-title">
              {dayMonth(card.nextDue, lang)}
              {card.emi != null && <> · {rupees(card.emi)}</>}
            </span>
          </span>
        </div>
      )}
    </AnswerCard>
  );
}

/**
 * S-M14 pay extra: two bars (as now vs paying more, end month on the right) and a ± ₹500 stepper
 * that re-runs the server's own whatIfExtra() on the loan figures it returned (no new query).
 */
export function ExtraCard({ card, head, t, lang, actions }) {
  const first = card.whatIf || {};
  const [extra, setExtra] = useState(first.extra || 500);
  const monthly = Boolean(first.monthly);
  const v = card.loan ? extraView(card.loan, extra, { monthly, today: card.today }) : { kind: first.kind, ...first };
  const per = t(monthly ? 'extra.perMonth' : 'extra.once');
  return (
    <AnswerCard label={t('extra.title')} chip={head} actions={actions} className="sv-extra">
      {card.loan && (
        <div className="sv-stepper" role="group" aria-label={`${rupees(extra)} ${per}`}>
          <Button kind="outlined" icon="minus" aria-label={t('extra.less')} onClick={() => setExtra((x) => stepExtra(x, -1))} disabled={extra <= 500} />
          <span className="sv-stepper-value">
            <b>{rupees(extra)}</b>
            <span className="sv-row-sub">{per}</span>
          </span>
          <Button kind="outlined" icon="plus" aria-label={t('extra.more')} onClick={() => setExtra((x) => stepExtra(x, 1))} />
        </div>
      )}
      {v.kind === 'RESULT' ? (
        <>
          {v.baseEnd && <Bar label={t('extra.now')} end={monthYear(v.baseEnd, lang)} frac={1} kind="now" />}
          <Bar label={t('extra.withExtra')} end={monthYear(v.newEnd, lang)} frac={v.barNew} kind="new" />
          {v.monthsSaved != null && v.monthsSaved > 0 && <p className="sv-extra-saved">{t('extra.saved', { m: v.monthsSaved, i: groupInr(v.interestSaved || 0) })}</p>}
        </>
      ) : (
        <p className="sv-extra-saved">{t(v.kind === 'CLOSES_NOW' ? 'extra.closesNow' : 'extra.never')}</p>
      )}
      <p className="sv-note">
        <Icon name="info" size={20} /> {t('extra.note')}
      </p>
    </AnswerCard>
  );
}

function Bar({ label, end, frac, kind }) {
  return (
    <div className={`sv-bar is-${kind}`}>
      <span className="sv-bar-head">
        <span>{label}</span>
        <b>{end}</b>
      </span>
      <span className="sv-bar-track">
        <span className="sv-bar-fill" style={{ width: `${Math.max(4, Math.round(Math.min(1, frac) * 100))}%` }} />
      </span>
    </div>
  );
}
