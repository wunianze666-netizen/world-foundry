import { lazy, Suspense, useEffect, useReducer, useRef, useState } from 'react'
import { MissionView } from './game/MissionView'
import { getMissionView, missionReducer, newMission } from './game/mission'

const Workshop = lazy(() => import('./ui/App').then(module => ({ default: module.App })))
const MISSION_PROMPT = '做一个月下潮汐观测亭。用一个滑杆退潮，依次露出海星、珊瑚和黄铜罗盘，画面上的灯光也随潮水变化。'

function inWorkshop() {
  return new URLSearchParams(window.location.search).get('view') === 'forge'
}

export function Entry() {
  const [mission, dispatch] = useReducer(missionReducer, undefined, newMission)
  const [workshop, setWorkshop] = useState(inWorkshop)
  const [hasOpenedWorkshop, setHasOpenedWorkshop] = useState(inWorkshop)
  const [seed, setSeed] = useState('')
  const wasWorkshop = useRef(workshop)
  const view = getMissionView(mission)
  const compassFound = mission.stage === 'compass' && mission.compassRetrieved
  const readyToAdvance = (mission.stage === 'tidepool' && mission.clueFound) || compassFound
  const hotspot = view.hotspot
    ? { ...view.hotspot, x: view.hotspot.x * 100, y: view.hotspot.y * 100 }
    : undefined

  useEffect(() => {
    if (mission.stage === 'beacon') {
      const compass = new Image()
      compass.src = '/tide-compass.webp'
    }
  }, [mission.stage])

  useEffect(() => {
    function onHistory() {
      const destination = inWorkshop()
      setWorkshop(destination)
      if (destination) setHasOpenedWorkshop(true)
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  }, [])

  useEffect(() => {
    if (!workshop && wasWorkshop.current) {
      document.querySelector<HTMLElement>('.mv :is(.mv-hotspot, .mv-slider, .mv-action)')
        ?.focus({ preventScroll: true })
    }
    wasWorkshop.current = workshop
  }, [workshop])

  function navigate(destination: boolean) {
    const url = new URL(window.location.href)
    if (destination) {
      if (!hasOpenedWorkshop && view.mode === 'complete') setSeed(MISSION_PROMPT)
      url.searchParams.set('view', 'forge')
      setHasOpenedWorkshop(true)
    } else {
      url.searchParams.delete('view')
    }
    url.hash = ''
    window.history.pushState(null, '', url)
    setWorkshop(destination)
    window.scrollTo(0, 0)
  }

  return (
    <>
      {!workshop ? (
        <MissionView
          {...view}
          readyToAdvance={readyToAdvance}
          hotspot={hotspot}
          discovery={compassFound ? {
            src: '/tide-compass.webp',
            title: '礁底的黄铜罗盘',
            detail: '擦去水渍，盘上的刻度还能读清。',
          } : undefined}
          onHint={!hotspot && (view.mode === 'bearing' || view.mode === 'signal')
            ? () => dispatch({ type: 'hint' })
            : undefined}
          onValue={value => dispatch({ type: 'value', value })}
          onAction={() => dispatch({ type: 'action' })}
          onHotspot={() => dispatch({ type: 'hotspot' })}
          onForge={() => navigate(true)}
        />
      ) : null}
      {hasOpenedWorkshop ? (
        <div hidden={!workshop}>
          <Suspense fallback={<p className="entry-loading" role="status">正在打开铸造台…</p>}>
            <Workshop
              initialPrompt={seed}
              focusOnOpen={workshop}
              missionPrompt={view.mode === 'complete' ? MISSION_PROMPT : undefined}
              onPlay={() => navigate(false)}
            />
          </Suspense>
        </div>
      ) : null}
    </>
  )
}
