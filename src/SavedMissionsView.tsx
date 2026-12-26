import { useEffect, useState } from 'react';
import { Copy, FolderOpen, Link2, Save, Trash2, TriangleAlert } from 'lucide-react';
import { deleteMission, missionLink, missionName, savedMissions, type MissionDesign, type SavedMission } from './missionFile';
import { formatNumber } from './engineering';
import { HoldButton, SaveMark } from './interfaceMotion';
import './saved-missions.css';

type Props = {
  design: MissionDesign; savedId: string | null; unsaved: boolean;
  onSave: (asCopy: boolean) => void; onOpen: (saved: SavedMission) => void; onCopyLink: (design: MissionDesign) => void; onDeleted: (id: string) => void;
};

function read() {
  try { return { ...savedMissions(localStorage), error: '' }; }
  catch (error) { return { missions: [], unreadable: 0, error: (error as Error).message }; }
}

function linkFor(design: MissionDesign) {
  try { return { link: missionLink(design, window.location.href), error: '' }; }
  catch (error) { return { link: '', error: (error as Error).message }; }
}

export default function SavedMissionsView({ design, savedId, unsaved, onSave, onOpen, onCopyLink, onDeleted }: Props) {
  const [saved, setSaved] = useState(read);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const { link, error: linkError } = linkFor(design);

  // The strip above can save too, and so can another tab.
  useEffect(() => { setSaved(read()); }, [savedId, unsaved]);
  useEffect(() => {
    const refresh = () => setSaved(read());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  const remove = (id: string) => {
    setDeleting(null);
    try { deleteMission(localStorage, id); setProblem(''); onDeleted(id); } catch (error) { setProblem((error as Error).message); }
    setSaved(read());
  };

  const status = !savedId ? 'Not saved in this browser yet.' : unsaved ? 'You have changes that are not saved.' : 'Saved in this browser.';
  const alert = problem || saved.error || (saved.unreadable ? `${saved.unreadable} saved ${saved.unreadable === 1 ? 'mission' : 'missions'} could not be read. Nothing was deleted.` : '');

  return <div className="page">
    <div data-context-label="Saved Missions" className="page-header">
      <div><small>SAVED MISSIONS</small><h1>Keep a design, or send it to someone.</h1><p>Saved missions stay in this browser, on this device. Clearing the browser’s data removes them. To keep one elsewhere or show it to someone, use its link.</p></div>
    </div>

    <div className="report-grid">
      <section data-context-label="Mission on screen" className="card">
        <div className="card-head"><span><SaveMark size={17} saved={savedId !== null && !unsaved} /></span><b role="heading" aria-level={2}>Mission on screen</b></div>
        <h2 className="saved-name">{missionName(design)}</h2>
        <p className="saved-text">{status}</p>
        <div className="saved-actions">
          <button type="button" className="primary" onClick={() => onSave(false)}><Save size={15} /> {savedId ? 'Save changes' : 'Save mission'}</button>
          {savedId && <button type="button" onClick={() => onSave(true)}><Copy size={15} /> Save as a copy</button>}
        </div>
      </section>
      <section data-context-label="Share by link" className="card">
        <div className="card-head"><span><Link2 size={17} /></span><b role="heading" aria-level={2}>Share by link</b></div>
        {linkError ? <p role="alert" className="saved-text">There is no link yet. {linkError}</p> : <>
          <p className="saved-text">The link holds a copy of the whole design, so anyone who has it can read it. Changes you make later need a new link.</p>
          <div className="saved-link">
            <input aria-label="Link to this mission" readOnly value={link} onFocus={event => event.target.select()} />
            <button type="button" onClick={() => onCopyLink(design)}><Copy size={15} /> Copy link</button>
          </div>
        </>}
      </section>
    </div>

    <section data-context-label="Saved in this browser" className="card saved-card">
      <div className="card-head"><span><FolderOpen size={17} /></span><b role="heading" aria-level={2}>Saved in this browser</b></div>
      {alert && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{alert}</span></div>}
      {!saved.missions.length && !saved.error && <p className="saved-text">No saved missions yet.</p>}
      {saved.missions.length > 0 && <p className="saved-text">To delete a mission, hold its Delete button, or press it twice.</p>}
      {saved.missions.length > 0 && <ul className="saved-list">{saved.missions.map(item => {
        const name = missionName(item.design), { mission, orbit } = item.design;
        return <li key={item.id}>
          <div><b>{name}</b>{item.id === savedId && <em>On screen</em>}
            <p>{mission.type} · {mission.target} · {formatNumber(orbit.altitudeKm, 0)} km at {formatNumber(orbit.i, 1)}°</p>
            <p>Saved {item.savedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
          <div className="saved-actions">
            <button type="button" aria-label={`Open ${name}`} onClick={() => onOpen(item)}><FolderOpen size={15} /> Open</button>
            <button type="button" aria-label={`Copy link to ${name}`} onClick={() => onCopyLink(item.design)}><Link2 size={15} /> Copy link</button>
            <HoldButton className={deleting === item.id ? 'is-armed' : undefined} aria-label={deleting === item.id ? `Delete ${name} for good` : `Delete ${name}`} onPress={() => deleting === item.id ? remove(item.id) : setDeleting(item.id)} onHold={() => remove(item.id)} onBlur={() => setDeleting(null)}><Trash2 size={15} /> {deleting === item.id ? 'Delete for good' : 'Delete'}</HoldButton>
          </div>
        </li>;
      })}</ul>}
    </section>
  </div>;
}
