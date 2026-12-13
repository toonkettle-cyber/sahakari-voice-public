// Judge's guide on a phone-width screen (public demo only, below the 1024 px judge view): the short
// introduction, "Try it in 2 minutes", and one compact row per member. "Use this member" opens that
// society's login with the phone pre-filled; she still types the PIN on the keypad.
import { Intro, MembersTable, GuideLinks, TrySteps, LAPTOP_NOTE } from './Judge.jsx';

export default function Guide({ demo, societies, onUse, onSkip }) {
  return (
    <section className="screen guide guide-compact">
      <h2>Sahakari — ask your co-operative society, by voice</h2>
      <Intro />
      <h3 className="judge-h2">Try it in 2 minutes</h3>
      <TrySteps onFirst={() => onUse(demo.personas[0])} />
      <MembersTable demo={demo} societies={societies} onUse={onUse} compact />
      <GuideLinks demo={demo} />
      <p className="judge-note">{LAPTOP_NOTE}</p>
      <button type="button" className="link" onClick={onSkip}>
        Choose a society yourself →
      </button>
    </section>
  );
}
