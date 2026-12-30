import Letters from './Letters'
import './hrLettersForms.css'

export default function HrLettersFormsPage() {
  return (
    <div className="hlf-page">
      <header className="hlf-head">
        <div className="hlf-head-copy">
          <span className="hlf-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">description</span>
            DOCUMENT STUDIO · BSCT &amp; HR FORMS
          </span>
          <h1>Letters</h1>
          <p>Generate official NGO letters and dispatch volunteer WhatsApp messages.</p>
        </div>
      </header>

      <section className="hlf-letters-legacy" aria-label="Letters studio">
        <Letters />
      </section>
    </div>
  )
}
