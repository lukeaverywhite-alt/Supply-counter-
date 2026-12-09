import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { Drawer } from '../../components/Drawer'
import type { Topic } from './guide'
import './tutorial.css'

export function Tutorial({ topics }: { topics: Topic[] }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const matches = topics.filter(topic => [topic.title, ...topic.steps].some(text => text.toLocaleLowerCase().includes(query)))
  const close = () => { setOpen(false); setSearch('') }
  return <>
    <button type="button" className="secondary-button tutorial-launch" onClick={() => setOpen(true)}><BookOpen aria-hidden="true" /> App tutorial</button>
    {open && <Drawer title="App tutorial" icon={<BookOpen />} close={close}>
      <div className="app-tutorial">
        <label>Find a task<input type="search" value={search} placeholder="Search by action or item" onChange={event => setSearch(event.target.value)} /></label>
        {matches.map(topic => <details key={topic.title} open={query ? true : undefined}>
          <summary>{topic.title}</summary>
          <ol>{topic.steps.map(step => <li key={step}>{step}</li>)}</ol>
          {topic.visit && <button type="button" className="secondary-button" onClick={() => { close(); topic.visit?.() }}>Open {topic.title}</button>}
        </details>)}
        {!matches.length && <p role="status">No matching task. Try another word or clear the search.</p>}
      </div>
    </Drawer>}
  </>
}
