/**
 * NotebookZonePanel — the L2 panel of the notebooks zone.
 *
 * Journal and Playgrounds are not concepts — they are VIEWS within the
 * notebooks zone (the journal is a notebook's days; the playground is a
 * notebook). Each view keeps its own canonical route (/journal, /playgrounds)
 * and its own route-keyed ConditionsNavPanel, so a user's saved per-route
 * query configuration, shortcuts and facets bind to the view's route exactly
 * as before the zones were folded together. The panel selects the view by
 * route identity.
 */
import { useLocation } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { Calendar, FlaskConical, Library } from 'lucide-react'

import { ROUTE_PATTERNS } from '../../lib/routes'
import {
  JOURNAL_STREAM_PROFILE,
  NOTEBOOKS_STREAM_PROFILE,
  PLAYGROUNDS_STREAM_PROFILE,
} from '../../views/stream/streamProfile'
import type { NavPanelProps } from '../navTypes'
import { startsWithAny } from '../appNavTree'
import { createConditionsNavPanel } from './ConditionsNavPanel'

const journalViewActive = (loc: Location): boolean =>
  startsWithAny(loc.pathname, '/journal', '/day')

const playgroundsViewActive = (loc: Location): boolean =>
  startsWithAny(loc.pathname, '/playgrounds', '/playground')

const NotebooksConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All notebooks',
  icon: Library,
  route: ROUTE_PATTERNS.notebooks,
  profile: NOTEBOOKS_STREAM_PROFILE,
  familyActive: (loc: Location) =>
    startsWithAny(loc.pathname, '/notebooks', '/notebook', '/playgrounds', '/playground'),
})

export const JournalViewConditionsPanel = createConditionsNavPanel({
  landingLabel: 'My Notes',
  icon: Calendar,
  route: ROUTE_PATTERNS.journal,
  profile: JOURNAL_STREAM_PROFILE,
  familyActive: journalViewActive,
})

const PlaygroundsViewConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All playgrounds',
  icon: FlaskConical,
  route: ROUTE_PATTERNS.playgrounds,
  profile: PLAYGROUNDS_STREAM_PROFILE,
  familyActive: playgroundsViewActive,
})

/**
 * The notebooks-zone L2 panel selects the view by route identity: the
 * journal view's panel on /journal + /day/*, the playgrounds view's panel on
 * /playgrounds + /playground/*, the notebooks landing panel elsewhere in
 * the family.
 */
export function NotebookZonePanel(props: NavPanelProps) {
  const location = useLocation()
  if (journalViewActive(location)) return <JournalViewConditionsPanel {...props} />
  if (playgroundsViewActive(location)) return <PlaygroundsViewConditionsPanel {...props} />
  return <NotebooksConditionsPanel {...props} />
}
