import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Search } from 'lucide-react';

type Page<Id> = { id: Id; label: string; icon: ReactNode };

/** A search button that opens into a field and jumps to a workspace by name. */
export default function PageFinder<Id extends string>({ pages, onOpen }: { pages: Page<Id>[]; onOpen: (id: Id) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? pages.filter(page => words.every(word => page.label.toLowerCase().includes(word))) : [];

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);
  const close = () => { setOpen(false); setQuery(''); setActive(0); };
  const choose = (page: Page<Id> | undefined) => { if (page) { close(); onOpen(page.id); } };

  return <div className={open ? 'page-finder is-open' : 'page-finder'} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <button ref={button} type="button" aria-label="Find a page" aria-expanded={open} onMouseDown={event => { if (open) event.preventDefault(); }} onClick={() => open ? close() : setOpen(true)}><Search size={15} /></button>
    {open && <input ref={input} role="combobox" aria-label="Page name" aria-autocomplete="list" aria-expanded={found.length > 0} aria-controls={`${id}-list`} aria-activedescendant={found.length ? `${id}-${active}` : undefined}
      autoComplete="off" spellCheck={false} placeholder="Find a page" value={query} onChange={event => { setQuery(event.target.value); setActive(0); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { close(); button.current?.focus(); }
        else if (event.key === 'Enter') choose(found[active]);
        else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && found.length) { event.preventDefault(); setActive(index => (index + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); }
      }} />}
    {open && words.length > 0 && <div className="page-finder-results">
      {found.length === 0 && <p>No page has that name.</p>}
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Pages">{found.map((page, index) => <li key={page.id} id={`${id}-${index}`} role="option" aria-selected={index === active} onMouseDown={event => event.preventDefault()} onPointerMove={() => setActive(index)} onClick={() => choose(page)}>{page.icon}{page.label}</li>)}</ul>
    </div>}
  </div>;
}
