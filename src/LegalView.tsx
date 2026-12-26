import type { ReactNode } from 'react';
import { LEGAL_PAGES, type LegalPage } from './legalPages';
import './legal.css';

/**
 * Every statement about data here describes what this code and its hosting do. Change the text in the same
 * pull request as anything that stores data, contacts another service or adds an account.
 */
const UPDATED = '27 December 2026';
const ISSUES = 'https://github.com/psytronot/Aryaksha/issues';

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

const Contact = () => <><h2>Contact</h2><p>To ask a question or report a problem, <Out href={ISSUES}>open an issue on GitHub</Out>. Issues are public, so leave out anything private.</p></>;

function Privacy() {
  return <>
    <h2>What Aryaksha does not collect</h2>
    <p>Aryaksha has no accounts and never asks for your name, email address or age. It sets no cookies and has no advertising or visitor tracking.</p>

    <h2>What stays in your browser</h2>
    <p>Aryaksha keeps these things in your browser’s storage, on your device:</p>
    <ul>
      <li>the missions you save</li>
      <li>whether the Context Coach is on or off</li>
      <li>the latest space weather reading, so that it is downloaded less often</li>
    </ul>
    <p>They stay there until you remove them. You can delete a mission in Saved Missions, or clear this site’s data in your browser settings to remove everything.</p>
    <p>Telemetry, tracking and satellite files that you open are read in your browser and are not uploaded.</p>

    <h2>Links you share</h2>
    <p>A mission link contains the whole design, including its name and target. Anyone who has the link can read it. The design sits after the # sign, a part of the address that browsers do not send to our server. An app that you send the link through can still see all of it.</p>

    <h2>What is sent over the internet</h2>
    <p>Any website you visit receives your IP address and basic browser details, because it needs them to reply. While you use Aryaksha, your browser contacts:</p>
    <ul>
      <li><b>Our servers.</b> They send you the site and some space images. When you run Mission Analysis, they also receive the altitude, inclination, eccentricity and time you entered. They use those numbers for the calculation and do not store them. Our server counts requests from each IP address to prevent overload. The count is held in memory and is lost whenever the server restarts.</li>
      <li><b>Render</b>, the company that hosts our servers, which uses Cloudflare to deliver the traffic. The servers that do calculations are in Singapore. These companies may keep their own technical records. See <Out href="https://render.com/privacy">Render’s privacy policy</Out>.</li>
      <li><b>CelesTrak</b>, for satellite orbits and space weather. See <Out href="https://celestrak.org/">celestrak.org</Out>.</li>
      <li><b>NASA</b>, for pictures of Earth in the 3D view. See <Out href="https://www.nasa.gov/privacy/">NASA’s privacy policy</Out>.</li>
    </ul>
    <p>Links to other websites take you to services with their own privacy policies.</p>

    <h2>Changes</h2>
    <p>If what Aryaksha does with data changes, this page will change too, along with the date at the top.</p>
    <Contact />
  </>;
}

function Terms() {
  return <>
    <h2>About these terms</h2>
    <p>These terms cover the Aryaksha website, made by Sai Akhil Malladi. By using the site you agree to them. If you do not agree, please do not use it.</p>

    <h2>What Aryaksha is for</h2>
    <p>Aryaksha is a free tool for learning about space engineering and trying out early design ideas. Its models are simplified and its results can be wrong. It is not certified for flight.</p>
    <p>Do not rely on it to build, launch or operate a spacecraft, or for any decision that affects safety. Have a qualified engineer check anything that matters.</p>

    <h2>Your missions</h2>
    <p>The designs you create are yours, and you may use and share the reports you make from them. Saved missions exist only in your browser. We have no copy and cannot recover one, so keep the link or the report of any design you want to keep.</p>

    <h2>Fair use</h2>
    <p>Please do not try to break into, overload or disrupt the site, or use it to break the law. The server limits how many requests it accepts each minute.</p>

    <h2>Who owns what</h2>
    <p>Aryaksha’s own code, design and text are © 2026 Sai Akhil Malladi, all rights reserved. The code can be read on GitHub, but it has no open-source licence, so ask before you copy or reuse it.</p>
    <p>Satellite data comes from CelesTrak and pictures of Earth and the Moon come from NASA and its partners. Those materials, and the software libraries that Aryaksha uses, belong to their owners and keep their own terms. None of these organisations endorses Aryaksha.</p>

    <h2>Availability</h2>
    <p>The site is provided as it is, with no promise that it will be available, accurate or free of errors. It may be slow to start, and it may change or close at any time.</p>

    <h2>Responsibility</h2>
    <p>As far as the law allows, Sai Akhil Malladi is not responsible for loss or damage that comes from using Aryaksha or relying on its results. Nothing here removes rights that the law gives you.</p>

    <h2>Changes</h2>
    <p>These terms may change. The date at the top shows when they last did.</p>
    <Contact />
  </>;
}

const INTRO: Record<LegalPage, string> = {
  privacy: 'Your saved missions stay on your device unless you share them. This page explains what is stored, where, and who your browser contacts.',
  terms: 'The rules for using Aryaksha, in plain words.'
};

export default function LegalView({ page }: { page: LegalPage }) {
  return <div className="page">
    <div className="page-header"><div><small>LAST UPDATED {UPDATED.toUpperCase()}</small><h1>{LEGAL_PAGES[page]}</h1><p>{INTRO[page]}</p></div></div>
    <article className="card legal-copy">{page === 'privacy' ? <Privacy /> : <Terms />}</article>
  </div>;
}
