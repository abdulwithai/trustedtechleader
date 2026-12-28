// Connects each industry page (site/industries/) to its pictures, proof section and related pages.
import { esc } from '../lib.mjs';
import { sec, pic, lnk } from './parts.mjs';
import { tradeName, forTrade } from './related.mjs';
import { render } from '../industries/kit.mjs';
import { textsFor } from '../texts.mjs';
import home from '../industries/home-services.mjs';
import health from '../industries/health.mjs';
import office from '../industries/legal-business.mjs';
import making from '../industries/making.mjs';
import moving from '../industries/moving.mjs';

const PAGES = { ...home, ...health, ...office, ...making, ...moving };
const PROOF = { healthcare: '12-industry-healthcare', insurance: '13-industry-insurance', logistics: '14-industry-logistics', 'professional-services': '15-industry-professional-services', 'financial-services': '16-industry-financial-services', manufacturing: '17-industry-manufacturing', 'real-estate': '18-industry-real-estate' };
/** The seven industries in the main menu use the homepage pictures. */
export const INDUSTRY_IMAGE = { healthcare: 'healthcare', insurance: 'insurance', logistics: 'logistics', 'professional-services': 'professional', 'financial-services': 'finance', manufacturing: 'manufacturing', 'real-estate': 'realestate' };
const ALT = { healthcare: 'A patient checking in at a clinic front desk', insurance: 'An insurance agent with a headset reading a form at a desk', logistics: 'A warehouse worker checking stock on a tablet', 'professional-services': 'Colleagues reviewing documents around a table', 'financial-services': 'A bookkeeper working through a stack of statements', manufacturing: 'Machinists checking a part together', 'real-estate': 'An agent opening the front door to a buyer' };
const RELATED = { insurance: ['financial-services', 'law-firms', 'professional-services'], 'real-estate': ['construction', 'remodeling', 'insurance'] };

/** Google titles: "AI Automation for …". The seven main pages have theirs in site/pages/. */
const TITLE = {
  'roofing': 'Roofers',
  'hvac': 'HVAC Companies',
  'plumbing': 'Plumbers',
  'electricians': 'Electricians',
  'foundation-repair': 'Foundation Repair Companies',
  'remodeling': 'Remodelers',
  'construction': 'Construction Companies',
  'orthodontists': 'Orthodontists',
  'dental': 'Dental Practices',
  'medical-practices': 'Medical Practices',
  'med-spas': 'Med Spas',
  'plastic-surgery': 'Plastic Surgeons',
  'chiropractic': 'Chiropractors',
  'personal-injury-law': 'Personal Injury Lawyers',
  'family-law': 'Family Lawyers',
  'criminal-defense-law': 'Criminal Defense Lawyers',
  'law-firms': 'Law Firms',
  'software': 'Software Companies',
  '3d-additive-manufacturing': '3D Printing Companies',
  'chemical-manufacturing': 'Chemical Manufacturers',
  'electronics-manufacturing': 'Electronics Manufacturers',
  'equipment-manufacturing': 'Equipment Manufacturers',
  'finishing-plating': 'Finishing and Plating Shops',
  'job-shops': 'CNC Job Shops',
  'industrial': 'Industrial Suppliers',
  'oem': 'OEM Parts Teams',
  'tube-pipe-fabrication': 'Tube and Pipe Fabricators',
  'welding-fabrication': 'Welding and Fabrication Shops',
  'diesel-oil-gas': 'Fuel and Oilfield Service',
  'distribution': 'Distributors',
  'energy-renewables': 'Solar and Battery Installers',
  'materials-handling': 'Forklift and Racking Dealers',
  'packaging': 'Packaging Companies',
};

const LOOKS = ['split', 'pill', 'bar', 'reply'];
const get = (slug) => { if (!PAGES[slug]) throw new Error('No industry page for ' + slug); return { ...PAGES[slug], ...textsFor(`/industries/${slug}/`, 'eyebrow', 'h1', 'lead') }; };
/** What search engines read: the service in words, and a description of what the page now offers. */
export const industryInfo = (slug) => { const p = get(slug); return { title: p.metaTitle ?? (TITLE[slug] && `AI Automation for ${TITLE[slug]} | TrustedTechLeader`), service: 'AI automation ' + p.who.replace(/^F/, 'f'), description: p.lead }; };

export function industryPage(slug, d0) {
  const { byslug, media, images } = d0;
  const p = get(slug), old = byslug[slug], k = INDUSTRY_IMAGE[slug], d = media[`industry/${slug}/detail`];
  const photo = k ? pic(`@img/${k}`, ALT[slug], images[k].w, images[k].h) : pic(d.src, d.alt, d.width, d.height);
  const name = (s) => tradeName(s, byslug);
  const rel = RELATED[slug] ?? old.related;
  const related = sec(`<p class="n-rel"><b>Close to your line of work</b>${rel.map((r) => lnk(`/industries/${r}/`, esc(name(r)))).join('')}${lnk('/industries/', 'All industries')}${forTrade(slug, d0)}</p>`);
  const found = { ...p.found, look: LOOKS[Object.keys(PAGES).indexOf(slug) % LOOKS.length] };
  return render({ ...p, found, nav: name(slug) }, { photo, related, proof: PROOF[slug] ? `<!-- include: proof/${PROOF[slug]}.html -->` : '' });
}
