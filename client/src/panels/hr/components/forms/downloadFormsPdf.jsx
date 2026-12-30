import { createRoot } from 'react-dom/client'
import html2canvas from 'html2canvas'
import jsPDF from 'jspdf'
import WelcomeLetter from './WelcomeLetter'
import Template1 from './Template1'
import Template2 from './Template2'
import Template3 from './Template3'
import Template4 from './Template4'
import Template5 from './Template5'
import Template6 from './Template6'

// Renders the full joining-form set off-screen (same templates used by the
// print view) and rasterises each page into a single downloadable PDF.
function FormsPdfDocument({ data }) {
  return (
    <div className="forms-pdf-doc">
      <WelcomeLetter personal={data.personal} ngoName={data.ngoName} ngoCode={data.ngoCode} mode="full" />
      <Template1 personal={data.personal} education={data.education} family={data.family || []} organizations={data.organizations || []} photo_url={data.photo_url || ''} ngoName={data.ngoName} ngoCode={data.ngoCode} />
      <Template2 ngoName={data.ngoName} ngoCode={data.ngoCode} />
      <Template3 personal={data.personal} declarationDate={data.declarationDate} place={data.place} ngoName={data.ngoName} ngoCode={data.ngoCode} />
      <Template4 personal={data.personal} signatureUrl={data.signature_url || ''} ngoName={data.ngoName} ngoCode={data.ngoCode} />
      <Template5 personal={data.personal} declarationDate={data.declarationDate} place={data.place} signatureUrl={data.signature_url || ''} signatureDate={data.signature_signed_at || null} ngoName={data.ngoName} ngoCode={data.ngoCode} />
      <Template6 personal={data.personal} declarationDate={data.declarationDate} place={data.place} signatureUrl={data.signature_url || ''} ngoName={data.ngoName} ngoCode={data.ngoCode} />
    </div>
  )
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms))

const waitForImages = async (root) => {
  const imgs = [...root.querySelectorAll('img')]
  await Promise.all(imgs.map((img) => (
    img.complete
      ? Promise.resolve()
      : new Promise((res) => { img.onload = res; img.onerror = res })
  )))
}

const BLANK_IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='

// Remote photos/signatures must be inlined before html2canvas runs; otherwise a
// cross-origin image without CORS headers would taint the canvas and block the
// download. If one cannot be fetched, fall back to a blank pixel so the rest
// of the PDF still renders.
const inlineRemoteImages = async (root) => {
  const imgs = [...root.querySelectorAll('img')]
  await Promise.all(imgs.map(async (img) => {
    const raw = img.getAttribute('src') || ''
    if (!/^https?:\/\//i.test(raw)) return
    try {
      const res = await fetch(raw, { mode: 'cors' })
      if (!res.ok) throw new Error('fetch failed')
      const blob = await res.blob()
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => resolve(fr.result)
        fr.onerror = reject
        fr.readAsDataURL(blob)
      })
      img.src = dataUrl
    } catch {
      img.src = BLANK_IMG
    }
  }))
  await waitForImages(root)
}

export async function downloadFormsPdf(data, fileName = 'Joining_Form.pdf') {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:absolute;left:0;top:0;width:900px;background:#ffffff;z-index:-9999;pointer-events:none;overflow:hidden;'
  document.body.appendChild(host)
  const root = createRoot(host)
  root.render(<FormsPdfDocument data={data} />)
  try {
    // let React commit the templates (and their embedded <style> blocks) plus
    // fonts and remote photo/signature images settle before rasterising.
    await sleep(350)
    await document.fonts?.ready
    await waitForImages(host)
    await inlineRemoteImages(host)
    await sleep(120)

    const pages = [...host.querySelectorAll('.print-page')]
      .map((p) => p.querySelector('.wl, .t1, .t2, .t4, .t5, .t6') || p)
      .filter(Boolean)
    if (!pages.length) throw new Error('No form pages to export')

    const pdf = new jsPDF('p', 'mm', 'a4')
    const pdfW = pdf.internal.pageSize.getWidth()
    const pdfH = pdf.internal.pageSize.getHeight()

    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        windowWidth: 900,
      })
      if (i > 0) pdf.addPage()
      const imgData = canvas.toDataURL('image/jpeg', 0.95)
      const ratio = Math.min(pdfW / canvas.width, pdfH / canvas.height)
      const w = canvas.width * ratio
      const h = canvas.height * ratio
      pdf.addImage(imgData, 'JPEG', (pdfW - w) / 2, 0, w, h)
    }
    pdf.save(fileName)
  } finally {
    root.unmount()
    host.remove()
  }
}
